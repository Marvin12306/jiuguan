package cn.jiuguan.service;

import cn.jiuguan.EventScoreSocket;
import cn.jiuguan.common.DrawEntry;
import cn.jiuguan.common.EventTeamSettings;
import cn.jiuguan.common.Problems;
import cn.jiuguan.dto.EventDetail.CutoffPlan;
import cn.jiuguan.dto.EventView;
import cn.jiuguan.entity.EventDraw;
import cn.jiuguan.entity.EventStage;
import cn.jiuguan.entity.EventTableEntity;
import cn.jiuguan.mapper.AuditEventMapper;
import cn.jiuguan.mapper.EventDrawMapper;
import cn.jiuguan.mapper.EventMapper;
import cn.jiuguan.mapper.EventStageMapper;
import cn.jiuguan.mapper.EventSeatingMapper;
import cn.jiuguan.mapper.EventTableMapper;
import cn.jiuguan.mapper.EventTableSeatMapper;
import cn.jiuguan.mapper.model.EventDrawEntryRow;
import cn.jiuguan.mapper.model.EventDrawRule;
import cn.jiuguan.mapper.model.EventDrawTeamRules;
import cn.jiuguan.mapper.model.EventTeamIdRow;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Random;
import org.springframework.stereotype.Service;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.annotation.Transactional;

/**
 * 抽签：报名截止时自动分桌，以及晋级后的下一轮分桌。
 *
 * <p>随机种子落库（{@code random_seed} + {@code algorithm_version = shuffle-v1}），
 * 同一份名单和种子能复现同一套分桌。种子在写入抽签行之前生成，
 * 所以即使分桌中途失败回滚，也不会留下「有种子没分桌」的记录。
 *
 * <p>人数不足以按公示赛制完成分桌时不发桌，而是把赛事置为 draw_blocked 并写明原因，
 * 主办方可以延期重抽，或确认系统建议的整桌方案。
 */
@Service
public class EventDrawService {
    private static final String ALGORITHM = "shuffle-v1";
    private static final int TABLE_SIZE = 8;

    private final EventDrawMapper draws;
    private final EventMapper events;
    private final EventStageMapper stages;
    private final EventSeatingMapper seating;
    private final EventTableMapper tables;
    private final EventTableSeatMapper seats;
    private final AuditEventMapper audits;
    private final EventTeamService teams;
    private final EventScoreSocket socket;
    private final SecureRandom random = new SecureRandom();

    public EventDrawService(EventDrawMapper draws, EventStageMapper stages, EventTableMapper tables,
                            EventTableSeatMapper seats, AuditEventMapper audits,
                            EventTeamService teams, EventScoreSocket socket, EventSeatingMapper seating, EventMapper events) {
        this.draws = draws;
        this.events = events;
        this.stages = stages;
        this.tables = tables;
        this.seats = seats;
        this.audits = audits;
        this.teams = teams;
        this.socket = socket;
        this.seating = seating;
    }

    /** 报名已截止、等待抽签的赛事。 */
    public List<Long> dueEvents() {
        return draws.selectDueEvents();
    }

    /** 报名截止抽签。赛事状态已变（不再是报名中）时什么都不做。 */
    @Transactional
    public void closeAndDraw(long event) {
        var state = events.selectLocked(event, true);
        if (state == null || !"registration_open".equals(state.status()) || state.registrationOpen()
            || state.registrationPending()) return;
        EventDrawRule rule = draws.selectRuleForEvent(event);
        var entries = entries(event);
        EventTeamSettings settings = draws.selectTeamSettings(event);
        String issue = null;
        if (entries.size() < state.capacity()) {
            issue = state.instantEvent() ? "即时赛事报名结束时未满员，未开赛"
                : "报名截止时未满员，等待主办方确认整桌方案或延长报名。";
        } else {
            issue = teams.validateDraw(event, settings, entries);
        }
        publish(event, 1, rule, entries, "cutoff", settings, issue, false);
    }

    private ArrayList<DrawEntry> entries(long event) {
        var result = new ArrayList<DrawEntry>();
        for (EventDrawEntryRow row : draws.selectEntries(event))
            result.add(new DrawEntry(row.registration(), row.gameId(), row.teamId()));
        return result;
    }

    private record Proposal(CutoffPlan plan, List<DrawEntry> selected, List<Long> moved) {}

    CutoffPlan preview(long id, EventView event) {
        return propose(id, event).plan();
    }

    /** 自由组队按战队最后一人报名时间确定满队顺序；零散成员不占正式席位。 */
    private Proposal propose(long id, EventView event) {
        var all = entries(id);
        var candidates = new ArrayList<DrawEntry>();
        if ("free".equals(event.teamMode())) {
            var groups = new HashMap<Long, List<DrawEntry>>();
            for (DrawEntry entry : all) {
                if (entry.teamId() == null) continue;
                var group = groups.computeIfAbsent(entry.teamId(), key -> new ArrayList<>());
                group.add(entry);
                if (group.size() == event.teamSize()) candidates.addAll(group);
            }
        } else candidates.addAll(all);
        int count = candidates.size() / TABLE_SIZE * TABLE_SIZE;
        var rule = draws.selectRuleForEvent(id);
        var seats = seating.settings(id);
        var pending = draws.selectPendingStage(id, 1);
        String issue = null;
        if (pending == null || count >= event.capacity())
            issue = "当前分桌状态不支持缩桌，请检查赛制或延长报名。";
        else if (all.size() != event.confirmed())
            issue = "正式名单中有无效账号，请先核对报名名单。";
        else if (count == 0)
            issue = "不足 8 人或完整战队不足一桌，请延长报名。";
        else if (rule.advanceTotals() != null && count <= Integer.parseInt(rule.advanceTotals().split(",")[0]))
            issue = "整桌人数必须多于首轮晋级名额，请延长报名。";
        else if (count == TABLE_SIZE && !rule.single() && rule.custom())
            issue = "该赛制须保留晋级轮，无法直接进行单桌决赛。";
        else if (rule.advanceTotals() == null && count > TABLE_SIZE &&
                !(event.advanceByTeamScore() ? EventTemplateService.canReachTeamFinal(count, rule.advance(), event.teamSize())
                                            : EventTemplateService.canReachFinal(count, rule.advance())))
            issue = "按原晋级名额无法产生 8 人决赛，请延长报名。";
        else if (seats != null && seats.firstRoundTeamLimit() != null &&
                 seats.firstRoundTeamLimit() * (count / TABLE_SIZE) < event.teamSize())
            issue = "整桌方案无法满足首轮每桌同队人数上限，请延长报名。";
        if (issue != null) return new Proposal(new CutoffPlan(0, 0, List.of(), issue, null), List.of(), List.of());

        var selected = candidates.subList(0, count);
        var playing = new HashSet<>(selected);
        var moved = all.stream().filter(entry -> !playing.contains(entry)).toList();
        String version = ActionSnapshot.digest("cutoff:" + id + ":" + pending + ":" + draws.nextRevision(pending)
            + ":" + event.capacity() + ":" + event.signupClosesAt() + ":" + event.startsAt()
            + ":" + rule + ":" + seats + ":" + all);
        var plan = new CutoffPlan(count / TABLE_SIZE, count, moved.stream().map(DrawEntry::gameId).toList(), null, version);
        return new Proposal(plan, selected, moved.stream().map(DrawEntry::registration).toList());
    }

    /** 调用方已持有赛事行锁；确认只接收预览版本，不接受客户端指定的人员名单。 */
    void confirmReduction(long id, EventView event, long actor, String snapshot) {
        var proposal = propose(id, event);
        var plan = proposal.plan();
        if (plan.snapshot() == null || !plan.snapshot().equals(snapshot))
            throw Problems.of(HttpStatus.CONFLICT, "报名名单或赛程已变化，请刷新后重新确认");
        if (draws.reduceCapacity(id, plan.players()) != 1 || !proposal.moved().isEmpty()
                && draws.moveToWaitlist(id, proposal.moved()) != proposal.moved().size())
            throw Problems.of(HttpStatus.CONFLICT, "当前已无法缩桌，请刷新后查看");
        var settings = draws.selectTeamSettings(id);
        if ("free".equals(settings.mode())) teams.removeEmpty(id);
        var selected = new ArrayList<>(proposal.selected());
        publish(id, 1, draws.selectRuleForEvent(id), selected, "cutoff", settings,
            teams.validateDraw(id, settings, selected), true);
        audits.insertReducedDraw(actor, id, event.capacity(), event.confirmed(), plan.players(), proposal.moved().toString());
    }

    /** 持有赛事行锁，和最后一桌的成绩确认同事务提交，历史成绩保留原座位。 */
    void rotate(long event, long stage, int round, int game, long actor) {
        long draw = seating.publishedDraw(stage);
        var settings = seating.settings(event);
        int limit = round == 1 && settings != null && settings.firstRoundTeamLimit() != null
            ? settings.firstRoundTeamLimit() : TABLE_SIZE;
        var slots = seating.seats(draw);
        long seed = random.nextLong();
        var order = SmartRotation.arrange(slots, seating.meetings(draw), limit, seed);
        var placements = new ArrayList<EventSeatingMapper.Seat>();
        for (int i = 0; i < slots.size(); i++) {
            var slot = slots.get(i);
            var player = order.get(i);
            placements.add(new EventSeatingMapper.Seat(0, slot.tableId(), slot.number(),
                player.registration(), player.userId(), player.teamId()));
        }
        if (seating.retireSeats(draw) != slots.size() || seating.placeSeats(draw, placements) != slots.size())
            throw new IllegalStateException("轮换座位人数不一致");
        audits.insertEventAction(actor, event, "event.rotated", draw + ":" + game + ":" + seed);
    }

    /** 晋级后的下一轮抽签。 */
    @Transactional
    public void drawNext(long event, long version, int stageNo, List<DrawEntry> entries) {
        EventDrawRule rule = draws.selectRuleByVersion(version);
        publish(event, stageNo, rule, new ArrayList<>(entries), "advanced", null, null, false);
    }

    private void publish(long event, int stageNo, EventDrawRule rule, ArrayList<DrawEntry> entries,
                         String source, EventTeamSettings settings, String teamIssue, boolean reduced) {
        String cutoffIssue = teamIssue;
        EventDrawTeamRules team = draws.selectTeamRules(event);
        var seatSettings = seating.settings(event);
        // 随机分桌也可以按整队抽签，不能因为存在分桌配置就拆散战队。
        boolean together = Boolean.TRUE.equals(team.together())
            && (stageNo == 1 || Boolean.TRUE.equals(team.advanceByTeamScore()));
        int count = entries.size();
        int tableCount = Math.max(1, (count + TABLE_SIZE - 1) / TABLE_SIZE);
        boolean finalStage = rule.single() || tableCount == 1;
        Integer total = rule.advanceTotals() == null || finalStage ? null
            : Integer.valueOf(rule.advanceTotals().split(",")[stageNo - 1]);
        if (total != null && (count <= total || (count % TABLE_SIZE != 0 && (team.size() != null || draws.rotating(rule.version())))))
            teamIssue = "人数须多于晋级名额，团队赛与轮换赛还须满 8 人桌";
        int teamLimit = seatSettings != null && stageNo == 1 && seatSettings.firstRoundTeamLimit() != null
            ? seatSettings.firstRoundTeamLimit() : TABLE_SIZE;
        if (seatSettings != null && count > 0 && teamLimit * tableCount < team.size())
            teamIssue = "首轮桌数不足，无法满足每桌同队人数上限";
        if (together && seatSettings != null && ("free".equals(seatSettings.mode()) || teamLimit < team.size()))
            teamIssue = "同队同桌与自由选桌或同队人数上限冲突，请核对分桌设置";
        if (total == null && Boolean.TRUE.equals(team.advanceByTeamScore()) && !finalStage && count > 0
                && !EventTemplateService.canReachTeamFinal(count, rule.advance(), team.size()))
            teamIssue = "有效选手人数无法按团队配额分桌并晋级至八人决赛";
        if (together && count % TABLE_SIZE != 0)
            teamIssue = "有效选手人数不是 8 的倍数，无法安排同队选手同桌";
        boolean blocked = teamIssue != null
            || (finalStage ? count != TABLE_SIZE || ((rule.custom() || rule.advanceTotals() != null) && !rule.single() && stageNo == 1)
                : total == null && (count / tableCount <= rule.advance()
                    || rule.custom() && !EventTemplateService.canReachFinal(count, rule.advance())));
        if (reduced && blocked)
            throw Problems.of(HttpStatus.CONFLICT, "整桌方案不符合原赛制，未调整名单，请延长报名");
        Integer gameLimit = finalStage ? rule.finalGames() : rule.regular();
        Integer threshold = finalStage ? rule.threshold() : null;
        String kind = finalStage ? "final" : "qualifier";
        String stageStatus = blocked ? "pending" : "drawn";

        // 报名延期后重抽：复用待定阶段，revision 递增；否则新建阶段。
        Long pending = draws.selectPendingStage(event, stageNo);
        long stageId;
        int revision;
        if (pending != null) {
            stageId = pending;
            revision = draws.nextRevision(stageId);
            stages.updateForRedraw(stageId, kind, total, gameLimit, threshold, stageStatus);
        } else {
            revision = 1;
            var stage = new EventStage();
            stage.setEventId(event);
            stage.setRuleVersionId(rule.version());
            stage.setStageNo(stageNo);
            stage.setKind(kind);
            stage.setAdvanceTotal(total);
            stage.setGameLimit(gameLimit);
            stage.setPointsThreshold(threshold);
            stage.setStatus(stageStatus);
            stages.insert(stage);
            stageId = stage.getId();
        }

        long seed = random.nextLong();
        String reason = cutoffIssue != null ? cutoffIssue
            : teamIssue != null ? teamIssue
            : blocked ? "有效报名人数不足以按已公示赛制完成分桌"
            : reduced ? "主办方确认按完整八人桌分组"
            : revision > 1 ? "报名延期后重新分桌" : null;
        String requestKey = "stage:" + stageNo + (revision == 1 ? "" : ":" + revision);

        var draw = new EventDraw();
        draw.setEventId(event);
        draw.setStageId(stageId);
        draw.setRuleVersionId(rule.version());
        draw.setRevision(revision);
        draw.setStatus(blocked ? "blocked" : "published");
        draw.setRequestKey(requestKey);
        draw.setAlgorithmVersion(seatSettings == null ? ALGORITHM : "team-seating-v1");
        draw.setRandomSeed(Long.toString(seed));
        draw.setReason(reason);
        // published_at 没有默认值，且必须用数据库时钟；blocked 时留空。
        draws.insertDraw(draw);

        for (DrawEntry entry : entries) {
            draws.insertEntry(draw.getId(), event, entry.registration(), entry.gameId(), source);
        }

        if (!blocked) {
            if (settings != null && settings.mode().equals("random"))
                teams.assignRandom(event, settings.size(), entries, new Random(seed).nextLong());
            Collections.shuffle(entries, new Random(seed));
            if (together) groupByTeam(event, entries, team.size());
            var sizes = new ArrayList<Integer>();
            for (int i = 0; i < tableCount; i++)
                sizes.add(count / tableCount + (i < count % tableCount ? 1 : 0));
            boolean free = seatSettings != null && seatSettings.mode().equals("free");
            boolean constrained = seatSettings != null && teamLimit < team.size();
            List<List<DrawEntry>> allocation = List.of();
            if (constrained && !free) {
                var teamIds = new HashMap<Long, Long>();
                draws.selectTeamIds(event).forEach(row -> teamIds.put(row.registration(), row.teamId()));
                var roster = entries.stream().map(entry -> new DrawEntry(entry.registration(), entry.gameId(),
                    teamIds.get(entry.registration()))).toList();
                allocation = EventSeatAllocation.allocate(roster, sizes, java.util.Map.of(), teamLimit).orElseThrow();
            }
            int offset = 0;
            for (int i = 0; i < tableCount; i++) {
                int size = sizes.get(i);
                var table = new EventTableEntity();
                table.setDrawId(draw.getId());
                table.setTableNo(i + 1);
                table.setExpectedPlayers(size);
                table.setAdvanceCount(finalStage || total != null ? 0 : rule.advance());
                tables.insert(table);
                if (free) continue;
                List<DrawEntry> roster = constrained ? allocation.get(i) : entries.subList(offset, offset + size);
                for (int seat = 1; seat <= size; seat++)
                    seats.insertSeat(draw.getId(), table.getId(), seat, roster.get(seat - 1).registration());
                offset += size;
            }
        }

        draws.updateEventAfterDraw(event, blocked ? "draw_blocked" : "drawn");
        audits.insertDrawAudit(event, blocked, Long.toString(draw.getId()));
        socket.changedAfterCommit("events", event);
    }

    /** 同队选手排在一起：先按战队分组，再按组顺序摊平成新的名单。 */
    private void groupByTeam(long event, ArrayList<DrawEntry> entries, int teamSize) {
        var byRegistration = new HashMap<Long, Long>();
        for (EventTeamIdRow row : draws.selectTeamIds(event))
            byRegistration.put(row.registration(), row.teamId());
        var rosters = new LinkedHashMap<Long, List<DrawEntry>>();
        for (DrawEntry entry : entries)
            rosters.computeIfAbsent(byRegistration.get(entry.registration()), key -> new ArrayList<>()).add(entry);
        if (rosters.containsKey(null) || TABLE_SIZE % teamSize != 0
                || rosters.values().stream().anyMatch(roster -> roster.size() != teamSize))
            throw Problems.of(HttpStatus.CONFLICT, "参赛战队人数不完整，无法按整队分桌，请核对参赛名单");
        entries.clear();
        rosters.values().forEach(entries::addAll);
    }
}
