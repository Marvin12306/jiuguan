package cn.jiuguan.service;

import cn.jiuguan.EventScoreSocket;
import cn.jiuguan.common.DrawEntry;
import cn.jiuguan.common.EventTeamSettings;
import cn.jiuguan.entity.EventDraw;
import cn.jiuguan.entity.EventStage;
import cn.jiuguan.entity.EventTableEntity;
import cn.jiuguan.mapper.AuditEventMapper;
import cn.jiuguan.mapper.EventDrawMapper;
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
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Random;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 抽签：报名截止时自动分桌，以及晋级后的下一轮分桌。
 *
 * <p>随机种子落库（{@code random_seed} + {@code algorithm_version = shuffle-v1}），
 * 同一份名单和种子能复现同一套分桌。种子在写入抽签行之前生成，
 * 所以即使分桌中途失败回滚，也不会留下「有种子没分桌」的记录。
 *
 * <p>人数不足以按公示赛制完成分桌时不发桌，而是把赛事置为 draw_blocked 并写明原因，
 * 主办方延长报名后由定时任务重抽。
 */
@Service
public class EventDrawService {
    private static final String ALGORITHM = "shuffle-v1";
    private static final int TABLE_SIZE = 8;

    private final EventDrawMapper draws;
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
                            EventTeamService teams, EventScoreSocket socket, EventSeatingMapper seating) {
        this.draws = draws;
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
        if (!Boolean.TRUE.equals(draws.isDueForDraw(event))) return;
        EventDrawRule rule = draws.selectRuleForEvent(event);
        var rows = draws.selectEntries(event);
        var entries = new ArrayList<DrawEntry>(rows.size());
        for (EventDrawEntryRow row : rows) entries.add(new DrawEntry(row.registration(), row.gameId(), row.teamId()));
        EventTeamSettings settings = draws.selectTeamSettings(event);
        boolean instantNotFull = draws.isInstantAndNotFull(event, entries.size());
        String issue = instantNotFull ? "即时赛事报名结束时未满员，未开赛" : teams.validateDraw(event, settings, entries);
        publish(event, 1, rule, entries, "cutoff", settings, issue);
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
        publish(event, stageNo, rule, new ArrayList<>(entries), "advanced", null, null);
    }

    private void publish(long event, int stageNo, EventDrawRule rule, ArrayList<DrawEntry> entries,
                         String source, EventTeamSettings settings, String teamIssue) {
        EventDrawTeamRules team = draws.selectTeamRules(event);
        var seatSettings = seating.settings(event);
        // teammates_together 可空；原实现用 rs.getBoolean 对 NULL 取 false，这里必须显式判真。
        boolean together = seatSettings == null && Boolean.TRUE.equals(team.together())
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
        if (total == null && Boolean.TRUE.equals(team.advanceByTeamScore()) && !finalStage && count > 0
                && !EventTemplateService.canReachTeamFinal(count, rule.advance(), team.size()))
            teamIssue = "有效选手人数无法按团队配额分桌并晋级至八人决赛";
        if (together && count % TABLE_SIZE != 0)
            teamIssue = "有效选手人数不是 8 的倍数，无法安排同队选手同桌";
        boolean blocked = teamIssue != null
            || (finalStage ? count != TABLE_SIZE || ((rule.custom() || rule.advanceTotals() != null) && !rule.single() && stageNo == 1)
                : total == null && (count / tableCount <= rule.advance()
                    || rule.custom() && !EventTemplateService.canReachFinal(count, rule.advance())));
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
        String reason = teamIssue != null ? teamIssue
            : blocked ? "有效报名人数不足以按已公示赛制完成分桌"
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
            if (together) groupByTeam(event, entries);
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
    private void groupByTeam(long event, ArrayList<DrawEntry> entries) {
        var byRegistration = new HashMap<Long, Long>();
        for (EventTeamIdRow row : draws.selectTeamIds(event))
            byRegistration.put(row.registration(), row.teamId());
        var rosters = new LinkedHashMap<Long, List<DrawEntry>>();
        for (DrawEntry entry : entries)
            rosters.computeIfAbsent(byRegistration.get(entry.registration()), key -> new ArrayList<>()).add(entry);
        entries.clear();
        rosters.values().forEach(entries::addAll);
    }
}
