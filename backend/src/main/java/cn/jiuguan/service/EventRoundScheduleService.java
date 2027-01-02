package cn.jiuguan.service;

import cn.jiuguan.EventScoreSocket;
import cn.jiuguan.common.Problems;
import cn.jiuguan.dto.EventScheduleRound;
import cn.jiuguan.dto.EventSeating;
import cn.jiuguan.dto.EventView;
import cn.jiuguan.mapper.EventRoundScheduleMapper.Published;
import cn.jiuguan.mapper.AuditEventMapper;
import cn.jiuguan.mapper.EventMapper;
import cn.jiuguan.mapper.EventRoundScheduleMapper;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.TreeMap;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class EventRoundScheduleService {
    private static final Set<String> CLOSED = Set.of("cancelled", "completed", "results_public");
    private final EventMapper events;
    private final EventRoundScheduleMapper schedules;
    private final AccountService accounts;
    private final AuditEventMapper audits;
    private final EventScoreSocket socket;

    public EventRoundScheduleService(EventMapper events, EventRoundScheduleMapper schedules,
                                     AccountService accounts, AuditEventMapper audits, EventScoreSocket socket) {
        this.events = events;
        this.schedules = schedules;
        this.accounts = accounts;
        this.audits = audits;
        this.socket = socket;
    }

    public Map<Integer, Instant> times(long event) {
        var times = new TreeMap<Integer, Instant>();
        schedules.select(event).forEach(slot -> times.put(slot.number(), slot.startsAt().toInstant(ZoneOffset.UTC)));
        return times;
    }

    public boolean canEdit(Long actor, String status, long organizer) {
        return !CLOSED.contains(status) && accounts.canManageEvent(actor, organizer);
    }

    /** 已公布的桌位和名额优先，仅用规则快照推演尚未抽签的轮次。时间表不决定轮数。 */
    public List<EventScheduleRound> timeline(long id, EventView event, Map<Integer, Instant> times, EventSeating seating) {
        var rule = schedules.rule(id);
        if (rule == null) return List.of();
        var published = schedules.published(id).stream().collect(
            java.util.stream.Collectors.groupingBy(Published::stageNo));
        var quotas = rule.advanceTotals() == null ? new String[0] : rule.advanceTotals().split(",");
        var rounds = new ArrayList<EventScheduleRound>();
        var now = Instant.now();
        int players = event.capacity();
        for (int number = 1; number <= 32; number++) {
            var desks = published.getOrDefault(number, List.of());
            var actual = desks.isEmpty() ? null : desks.getFirst();
            if (actual != null) players = desks.stream().mapToInt(Published::expectedPlayers).sum();
            int count = actual == null ? (players + 7) / 8 : desks.size();
            boolean last = actual == null ? count == 1 : "final".equals(actual.kind());
            Integer perTable = null, advance = null;
            if (!last) {
                if (actual != null) {
                    advance = actual.advanceTotal();
                    if (advance == null) {
                        perTable = actual.advanceCount();
                        advance = desks.stream().mapToInt(Published::advanceCount).sum();
                    }
                } else if (number <= quotas.length && quotas[number - 1].matches("[1-9][0-9]{0,2}")) {
                    advance = Integer.valueOf(quotas[number - 1]);
                } else if (quotas.length == 0 && rule.advancePerTable() != null) {
                    perTable = rule.advancePerTable();
                    advance = count * perTable;
                }
                // 不为无法收敛的旧规则虚构晋级名额和决赛。
                if (advance == null || advance <= 0 || advance >= players) return List.of();
            }
            Instant start = number == 1 ? event.startsAt() : times.get(number);
            String state = roundState(event, number, desks, seating, start, now);
            rounds.add(new EventScheduleRound(number, last, actual != null, state, start, players, count,
                actual != null ? actual.gameLimit() : last ? rule.finalGames() : rule.regularGames(),
                actual != null ? actual.pointsThreshold() : last ? rule.finalThreshold() : null,
                last ? rule.checkThreshold() : null, last ? null : rule.rotationEvery(),
                advance, event.advanceByTeamScore() ? null : perTable,
                desks.stream().map(d -> new EventScheduleRound.Desk(d.tableNo(), d.expectedPlayers(), d.confirmedGames())).toList()));
            if (last) return List.copyOf(rounds);
            players = advance;
        }
        return List.of();
    }

    private static String roundState(EventView event, int number, List<Published> desks, EventSeating seating,
                                     Instant start, Instant now) {
        if (!desks.isEmpty() && "completed".equals(desks.getFirst().status())) return "completed";
        if ("cancelled".equals(event.status())) return "cancelled";
        if (desks.isEmpty()) {
            if (number > 1) return "upcoming";
            if ("draw_blocked".equals(event.status())) return "blocked";
            if ("registration_open".equals(event.status()) && event.signupClosesAt().isAfter(now))
                return event.signupOpensAt() != null && event.signupOpensAt().isAfter(now) ? "pending" : "signup";
            return "drawing";
        }
        if (desks.getFirst().reviewDue()) return "review";
        if (seating != null && seating.stage() == number && seating.tables().stream().anyMatch(t -> t.occupied() < t.capacity()))
            return "seating";
        if (desks.stream().anyMatch(t -> t.reportedGames() > 0)) return "playing";
        return start != null && start.isAfter(now) ? "scheduled" : "ready";
    }

    @Transactional
    public void replace(long event, long actor, Map<Integer, Instant> requested) {
        var state = events.selectState(event, true);
        if (state == null) throw Problems.of(HttpStatus.NOT_FOUND, "赛事不存在");
        if (!accounts.canManageEvent(actor, state.organizer()))
            throw Problems.of(HttpStatus.FORBIDDEN, "仅赛事主办方或协办管理员可设置各轮开赛时间");
        if (CLOSED.contains(state.state()))
            throw Problems.of(HttpStatus.CONFLICT, "当前赛事已结束，赛程不能修改");

        var current = times(event);
        if (current.equals(requested)) return;
        for (int round : schedules.startedRounds(event)) {
            if (!Objects.equals(current.get(round), requested.get(round)))
                throw Problems.of(HttpStatus.CONFLICT, "已开始报分的轮次不能改期");
        }
        Instant now = Instant.now();
        var summary = events.selectSummary(event);
        validateAfterFirst(requested, summary.instantEvent() ? null : summary.startsAt().toInstant(ZoneOffset.UTC));
        for (var entry : requested.entrySet()) {
            if (!Objects.equals(current.get(entry.getKey()), entry.getValue()) && !entry.getValue().isAfter(now))
                throw Problems.of(HttpStatus.BAD_REQUEST, "新增或调整的开赛时间须晚于当前时间");
        }

        schedules.delete(event);
        requested.forEach((number, instant) ->
            schedules.insert(event, number, LocalDateTime.ofInstant(instant, ZoneOffset.UTC)));
        audits.insertEventAction(actor, event, "event.round_schedule_updated", Long.toString(event));
        socket.changedAfterCommit("events", event);
    }

    public static void validateAfterFirst(Map<Integer, Instant> times, Instant first) {
        Instant previous = first;
        for (var entry : new TreeMap<>(times).entrySet()) {
            Instant start = entry.getValue();
            if (entry.getKey() < 2 || entry.getKey() > 32 || start == null
                || previous != null && !start.isAfter(previous))
                throw Problems.of(HttpStatus.BAD_REQUEST, "各轮开赛时间须按轮次递增，可配置第 2 至 32 轮");
            previous = start;
        }
    }
}
