package cn.jiuguan.service;

import cn.jiuguan.EventScoreSocket;
import cn.jiuguan.common.Problems;
import cn.jiuguan.mapper.AuditEventMapper;
import cn.jiuguan.mapper.EventMapper;
import cn.jiuguan.mapper.EventRoundScheduleMapper;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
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
