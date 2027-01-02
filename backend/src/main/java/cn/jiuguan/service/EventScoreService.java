package cn.jiuguan.service;

import cn.jiuguan.common.Player;
import cn.jiuguan.common.DrawEntry;
import cn.jiuguan.EventScoreSocket;
import cn.jiuguan.common.Problems;
import cn.jiuguan.dto.EventDetail.Withdrawal;
import cn.jiuguan.dto.EventScoreDesk;
import cn.jiuguan.dto.EventScoreGameResult;
import cn.jiuguan.dto.EventScoreReport;
import cn.jiuguan.dto.EventScoreResult;
import cn.jiuguan.dto.EventScoreSeat;
import cn.jiuguan.dto.EventScoreTableHistory;
import cn.jiuguan.dto.EventScoreTableStanding;
import cn.jiuguan.dto.EventScoreboard;
import cn.jiuguan.dto.EventSeatReplacement;
import cn.jiuguan.entity.EventGame;
import cn.jiuguan.mapper.AuditEventMapper;
import cn.jiuguan.mapper.EventGameMapper;
import cn.jiuguan.mapper.EventMapper;
import cn.jiuguan.mapper.EventStageMapper;
import cn.jiuguan.mapper.EventSeatingMapper;
import cn.jiuguan.mapper.EventTableSeatMapper;
import cn.jiuguan.mapper.model.EventCandidateRow;
import cn.jiuguan.mapper.model.EventGameRankRow;
import cn.jiuguan.mapper.model.EventHistoryTableRow;
import cn.jiuguan.mapper.model.EventRawSeatRow;
import cn.jiuguan.mapper.model.EventStageRow;
import cn.jiuguan.mapper.model.EventStageStandingRow;
import cn.jiuguan.mapper.model.EventStateRow;
import cn.jiuguan.mapper.model.EventTableRow;
import cn.jiuguan.mapper.model.EventVacantSeatRow;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.stream.Collectors;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * 赛事成绩：逐局报分、整桌确认、阶段结算、弃权补位。
 *
 * <p>积分聚合和名次排序在内存里做，因为要按「各局最佳名次」这类规则比较，
 * 纯 SQL 表达不了。详情和历史页都是整场批量取回再分组，避免按桌往返。
 */
@Service
public class EventScoreService {
    private static final List<String> REPORTABLE_STATE = List.of("drawn", "running");
    private static final String TEAM_TIE_BREAK =
        "团队总分 → 全队名次逐项比较 → 首次取得各档名次的局次逐项比较（越晚越优先） → 战队编号";
    private static final String POINTS_TIE_BREAK = "总分 → 各局最佳名次 → 最后一局";
    private static final String CHECK_TIE_BREAK = "听牌后第一 → 总分 → 各局最佳名次 → 最后一局";

    private final EventMapper events;
    private final EventStageMapper stages;
    private final EventSeatingMapper seating;
    private final EventGameMapper games;
    private final EventTableSeatMapper seats;
    private final AuditEventMapper audits;
    private final AccountService accounts;
    private final EventDrawService draws;
    private final EventRewardService rewards;
    private final PlayerAchievementService achievements;
    private final EventScoreSocket socket;

    public EventScoreService(EventMapper events, EventStageMapper stages, EventGameMapper games,
                             EventTableSeatMapper seats, AuditEventMapper audits, AccountService accounts,
                             EventDrawService draws, EventRewardService rewards, PlayerAchievementService achievements,
                             EventScoreSocket socket, EventSeatingMapper seating) {
        this.events = events;
        this.stages = stages;
        this.games = games;
        this.seats = seats;
        this.audits = audits;
        this.accounts = accounts;
        this.draws = draws;
        this.rewards = rewards;
        this.achievements = achievements;
        this.socket = socket;
        this.seating = seating;
    }

    /** 一名选手在一张桌上的累计成绩。 */
    record Standing(long registration, String snapshot, int points, List<Integer> ranks, int last,
                            List<EventScoreGameResult> games) {}
    private static final Comparator<Standing> STANDING_ORDER = Comparator.comparingInt(Standing::points).reversed()
        .thenComparing(Standing::ranks, EventScoreService::compareRanks)
        .thenComparingInt(Standing::last);

    private static final Comparator<Standing> OVERALL_ORDER =
        STANDING_ORDER.thenComparingLong(Standing::registration);

    private record RankClaim(String seatId, int rank) {}

    // ---------- 成绩页 ----------

    @Transactional(readOnly = true, isolation = org.springframework.transaction.annotation.Isolation.REPEATABLE_READ)
    public EventScoreboard view(long id, String authorization) {
        EventStateRow event = event(id, false);
        long actor = authorization == null ? 0 : accounts.requirePlayer(authorization).id();
        boolean organizer = accounts.canManageEvent(actor, event.organizer());
        Optional<EventStageRow> stage = stage(id);
        boolean roundReplacement = stage.isPresent()
            && (stage.get().number() == 1 || !events.isTeamAdvancement(id));
        Instant roundStartsAt = stage.map(EventStageRow::scheduledStart).map(start -> start.toInstant(ZoneOffset.UTC)).orElse(null);
        boolean waitingForRound = roundStartsAt != null && roundStartsAt.isAfter(Instant.now());
        List<EventScoreDesk> desks = List.of();
        List<EventScoreboard.Ranking> leaderboard = List.of();
        Integer places = stage.map(EventStageRow::advanceTotal).orElse(null);
        if (stage.isPresent()) {
            EventStageRow current = stage.get();
            boolean awaitingSeats = seating.awaitingSeats(current.id());
            List<EventTableRow> tableRows = stages.selectTables(current.id());
            List<Long> deskIds = tableRows.stream().map(EventTableRow::id).toList();
            Map<Long, Integer> nextGames = nextGames(deskIds);
            Map<Long, List<Standing>> standingsByDesk = standingsByTable(deskIds);
            Set<Long> myDesks = actor == 0 ? Set.of() : desksWithPlayer(deskIds, actor);
            Map<Long, List<RankClaim>> claimsByDesk = rankClaims(deskIds);
            Map<Long, List<EventRawSeatRow>> seatsByDesk = seatRows(deskIds);
            if (!tableRows.isEmpty()) {
                boolean finalRound = places == null && tableRows.getFirst().advanceCount() == 0;
                Integer size = events.selectTeamSize(id);
                if (size != null && (finalRound || events.isTeamAdvancement(id))) {
                    if (!finalRound) places = teamQuota(current, tableRows, size);
                    leaderboard = liveTeams(current.id(), actor, seatsByDesk, standingsByDesk);
                } else if (places != null) {
                    var mine = seatsByDesk.values().stream().flatMap(List::stream)
                        .filter(s -> s.userId() == actor).map(EventRawSeatRow::registration).collect(Collectors.toSet());
                    leaderboard = standingsByDesk.values().stream().flatMap(List::stream).sorted(OVERALL_ORDER)
                        .map(s -> new EventScoreboard.Ranking(s.snapshot(), s.points(), s.games().size(),
                            mine.contains(s.registration()), null)).toList();
                }
            }
            int firstPending = firstPending(deskIds, nextGames);
            desks = tableRows.stream().map(table -> {
                long desk = table.id();
                int next = nextGames.getOrDefault(desk, 1);
                List<Standing> scores = standingsByDesk.getOrDefault(desk, List.of());
                boolean complete = !readyForGame(current, next, scores);
                boolean waiting = !complete && waitingForTables(current, next, firstPending);
                boolean editing = !waiting && event.started() && !waitingForRound && !awaitingSeats && REPORTABLE_STATE.contains(event.state()) && !complete;
                List<RankClaim> claims = claimsByDesk.getOrDefault(desk, List.of());
                boolean atTable = myDesks.contains(desk);
                Integer threshold = current.checkThreshold();
                Set<Long> onCheck = threshold == null ? Set.of()
                    : scores.stream().filter(row -> row.points() >= threshold)
                        .map(Standing::registration).collect(Collectors.toSet());
                List<EventRawSeatRow> tableSeats = seatsByDesk.getOrDefault(desk, List.of());
                boolean managesTable = organizer || tableSeats.stream()
                    .anyMatch(seat -> seat.userId() == actor && seat.captain());
                List<EventScoreSeat> seatViews = tableSeats.stream().map(raw -> {
                    boolean canEdit = managesTable || raw.userId() == actor;
                    List<Integer> occupied = editing && canEdit
                        ? claims.stream().filter(claim -> !claim.seatId().equals(raw.seatId()))
                            .map(RankClaim::rank).distinct().toList()
                        : List.of();
                    // 名次只给主办方和同桌选手看，其他人拿到 null。
                    return new EventScoreSeat(raw.seatId(), raw.name(), Long.toString(raw.userId()),
                        organizer || atTable ? raw.rank() : null, editing && canEdit ? raw.version() : null,
                        editing && canEdit, raw.userId() == actor,
                        onCheck.contains(raw.registration()), occupied, raw.teamName(), raw.captain());
                }).toList();
                boolean canReplace = organizer && REPORTABLE_STATE.contains(event.state()) && !complete
                    && roundReplacement && !games.hasStartedReporting(desk);
                boolean canConfirm = editing && managesTable;
                return new EventScoreDesk(Long.toString(desk), table.number(), next, complete, waiting, editing,
                    atTable, canReplace, canConfirm, seatViews,
                    canConfirm ? ActionSnapshot.desk(desk, next, tableSeats) : null);
            }).toList();
        }
        List<EventScoreResult> results = stages.selectFinalResults(id).stream()
            .map(row -> new EventScoreResult(row.name(), row.rank(), row.points(), row.playerId(), row.teamName()))
            .toList();
        return new EventScoreboard(
            stage.map(EventStageRow::number).orElse(0),
            stage.map(EventStageRow::limit).orElse(null),
            stage.map(EventStageRow::threshold).orElse(null),
            stage.map(EventStageRow::checkThreshold).orElse(null),
            organizer, roundStartsAt, waitingForRound, desks, results, history(id),
            stage.map(EventStageRow::rotationEvery).orElse(null), places, leaderboard);
    }

    // 队名在本场内唯一。按报名记录匹配已确认成绩，轮换后沿用比赛当局的桌号。
    private List<EventScoreboard.Ranking> liveTeams(long stage, long actor,
            Map<Long, List<EventRawSeatRow>> seatsByDesk, Map<Long, List<Standing>> standingsByDesk) {
        var confirmed = standingsByDesk.values().stream().flatMap(List::stream)
            .collect(Collectors.toMap(Standing::registration, s -> s));
        Map<String, List<EventScoreboard.Member>> teams = new HashMap<>();
        for (var seats : seatsByDesk.values()) for (var seat : seats) {
            if (seat.teamName() == null) continue;
            var score = confirmed.get(seat.registration());
            var member = new EventScoreboard.Member(score == null ? seat.name() : score.snapshot(),
                score == null ? 0 : score.points(), score == null ? List.of() : score.games(), seat.userId() == actor);
            teams.computeIfAbsent(seat.teamName(), key -> new ArrayList<>()).add(member);
        }
        // 排序、同分规则与晋级查询保持一致，不按成员小计在前端重排。
        return stages.liveTeamPoints(stage).stream().map(t -> {
            var members = teams.getOrDefault(t.name(), List.of()).stream()
                .sorted(Comparator.comparing(EventScoreboard.Member::name)).toList();
            return new EventScoreboard.Ranking(t.name(), t.points(), t.games(),
                members.stream().anyMatch(EventScoreboard.Member::mine), members);
        }).toList();
    }

    /** 读取当前成绩；带版本号的客户端在版本落后时直接拒绝。 */
    private Integer currentRank(long game, long seat, Long expected) {
        var state = games.scoreState(game, seat);
        if (expected == null || (state == null ? 0L : state.version()) != expected)
            throw conflict("成绩已变动，请刷新后重新选择");
        return state == null ? null : state.rank();
    }

    private List<EventScoreTableHistory> history(long eventId) {
        List<EventHistoryTableRow> tables = stages.selectHistoryTables(eventId);
        if (tables.isEmpty()) return List.of();
        List<Long> deskIds = tables.stream().map(EventHistoryTableRow::id).toList();
        Map<Long, List<Standing>> standingsByTable = standingsByTable(deskIds);
        Map<Long, Integer> nextGames = nextGames(deskIds);
        // 轮换赛的每局桌号可能不同，历史总榜也沿用晋级时的完整排序。
        var overallPlaces = new HashMap<Long, Map<Long, Integer>>();
        tables.stream().filter(t -> t.advanceTotal() != null && !t.team())
            .collect(Collectors.groupingBy(EventHistoryTableRow::stageId)).forEach((stageId, group) -> {
                var positions = new HashMap<Long, Integer>();
                group.stream().flatMap(t -> standingsByTable.getOrDefault(t.id(), List.of()).stream())
                    .sorted(OVERALL_ORDER).forEach(row -> positions.put(row.registration(), positions.size() + 1));
                overallPlaces.put(stageId, positions);
            });
        return tables.stream().map(table -> {
            List<EventScoreTableStanding> rows = new ArrayList<>();
            List<Standing> scores = standingsByTable.getOrDefault(table.id(), List.of());
            Optional<Set<Long>> qualified;
            if (table.settled() && (table.advanceCount() > 0 || table.advanceTotal() != null)) {
                qualified = Optional.of(Set.copyOf(stages.selectSettledQualifiers(table.stageId())));
            } else if (table.team()) {
                qualified = Optional.empty();
            } else {
                qualified = settledTableQualifiers(table.advanceCount(), table.gameLimit(),
                    nextGames.getOrDefault(table.id(), 1), scores);
            }
            for (Standing standing : finalOrder(scores, table.settled() ? table.checkThreshold() : null)) {
                rows.add(new EventScoreTableStanding(rows.size() + 1, standing.snapshot(), standing.points(),
                    standing.games(), qualified.map(ids -> ids.contains(standing.registration())).orElse(null),
                    overallPlaces.getOrDefault(table.stageId(), Map.of()).get(standing.registration())));
            }
            return new EventScoreTableHistory(table.stage(), table.number(), table.advanceCount(), table.advanceTotal(), rows);
        }).toList();
    }

    /**
     * 这一桌是否已经打完该打的局数。
     * 返回空表示还没打完，也就是「尚未产生晋级名单」。
     */
    public Optional<Set<Long>> settledTableQualifiers(long desk, int quota, Integer gameLimit) {
        return settledTableQualifiers(quota, gameLimit, nextGame(desk), standings(desk));
    }

    private Optional<Set<Long>> settledTableQualifiers(int quota, Integer gameLimit, int next, List<Standing> scores) {
        if (quota <= 0 || gameLimit == null || next <= gameLimit) return Optional.empty();
        return Optional.of(Set.copyOf(scores.stream().limit(quota).map(Standing::registration).toList()));
    }

    // ---------- 报分与确认 ----------

    @Transactional
    public void report(long id, long desk, int number, long seat, EventScoreReport input, String authorization) {
        long actor = accounts.requirePlayer(authorization).id();
        EventStateRow event = event(id, true);
        EventStageRow stage = checkCurrent(id, desk, number, event);
        requireSeatEditor(id, desk, seat, actor, event);
        Long existing = games.selectOpenGame(desk, number);
        long game;
        if (existing == null) {
            var opened = new EventGame();
            opened.setTableId(desk);
            opened.setGameNo(number);
            games.insertGame(opened);
            game = opened.getId();
        } else {
            game = existing;
        }
        if (input.rank().equals(currentRank(game, seat, input.version()))) return;
        if (games.existsRankTaken(game, input.rank(), seat))
            throw conflict("该名次已被其他玩家登记，请刷新后选择空余名次");
        audits.insertScoreReportedAudit(id, actor, game + ":" + seat, game, seat, input.rank());
        games.upsertResult(game, desk, seat, input.rank(), actor);
        rewards.lockAtStart(id);
        events.markRunning(id);
        stages.markRunning(stage.id());
        socket.changedAfterCommit("events", id);
    }

    @Transactional
    public void clearRank(long id, long desk, int number, long seat, int rank, Long version, String authorization) {
        long actor = accounts.requirePlayer(authorization).id();
        EventStateRow event = event(id, true);
        checkCurrent(id, desk, number, event);
        requireSeatEditor(id, desk, seat, actor, event);
        Long game = games.selectOpenGame(desk, number);
        if (game == null) throw conflict("名次已变化，请刷新后重试");
        currentRank(game, seat, version);
        if (games.clearSubmittedRank(game, seat, rank) == 0) throw conflict("名次已变化，请刷新后重试");
        audits.insertRankClearedAudit(id, actor, game + ":" + seat, rank);
        socket.changedAfterCommit("events", id);
    }

    @Transactional
    public void confirm(long id, long desk, int number, String authorization, String snapshot) {
        long actor = accounts.requirePlayer(authorization).id();
        EventStateRow event = event(id, true);
        if (!accounts.canManageEvent(actor, event.organizer()) && !seats.isCaptain(desk, id, actor))
            throw forbidden("仅主办方、协办管理员或本桌队长可确认成绩");
        EventStageRow stage = checkCurrent(id, desk, number, event);
        Long game = games.selectOpenGame(desk, number);
        if (game == null) throw conflict("本局尚未报分");
        if (!games.isScorecardComplete(game, desk)) throw conflict("全员名次齐全且没有重复后才能确认");
        if (snapshot == null || snapshot.isBlank()) throw conflict("请更新小程序或刷新网页后再操作");
        if (!ActionSnapshot.desk(desk, number, seats.selectSeats(List.of(desk))).equals(snapshot))
            throw conflict("本桌成绩已变化，请刷新后重新核对");
        achievements.confirmEvent(game, actor);
        audits.insertGameConfirmedAudit(id, actor, Long.toString(game));
        socket.changedAfterCommit("events", id);
        List<EventTableRow> tables = stages.selectTables(stage.id());
        if (stage.rotationEvery() != null) {
            var ids = tables.stream().map(EventTableRow::id).toList();
            int pending = firstPending(ids, nextGames(ids));
            if (pending <= stage.limit()) {
                if (number % stage.rotationEvery() == 0 && pending == number + 1)
                    draws.rotate(id, stage.id(), stage.number(), number, actor);
                return;
            }
        } else if (tables.stream().anyMatch(table -> readyForGame(stage, table.id(), nextGame(table.id())))) return;
        if (stages.awaitReview(stage.id()) == 0) settle(id, actor, stage, tables);
    }

    void releaseReview(long event,long actor,long stageId) {
        var current=stages.selectCurrent(event);
        if (current==null || current.id()!=stageId) throw conflict("轮次已变更");
        settle(event,actor,current,stages.selectTables(stageId));
    }

    List<Long> proposed(long event) {
        var stage=stages.selectCurrent(event);
        if(stage.advanceTotal()!=null)
            return overallOrder(stage.id()).stream().limit(stage.advanceTotal()).map(Standing::registration).toList();
        var tables=stages.selectTables(stage.id());
        var board=standingsByTable(tables.stream().map(EventTableRow::id).toList());
        return tables.stream().flatMap(table->board.getOrDefault(table.id(),List.of()).stream()
            .limit(table.advanceCount())).map(Standing::registration).toList();
    }

    List<Standing> overallOrder(long stageId) {
        var ids=stages.selectTables(stageId).stream().map(EventTableRow::id).toList();
        return standingsByTable(ids).values().stream().flatMap(List::stream).sorted(OVERALL_ORDER).toList();
    }

    /** 本阶段所有桌都打完才结算：写阶段排名、决赛名次，然后抽下一轮或公开结果。 */
    private void settle(long event, long actor, EventStageRow stage, List<EventTableRow> tables) {
        var advancing = new ArrayList<DrawEntry>();
        boolean overall = stage.advanceTotal() != null;
        boolean finalRound = !overall && tables.getFirst().advanceCount() == 0;
        boolean teamRound = !finalRound && events.isTeamAdvancement(event);
        var scoresByDesk = standingsByTable(tables.stream().map(EventTableRow::id).toList());
        Map<Long, Integer> overallPlaces = new HashMap<>();
        Set<Long> qualified = Set.of();
        if (teamRound) {
            qualified = teamQualifiers(event, stage, tables);
        } else if (overall) {
            var ordered = scoresByDesk.values().stream().flatMap(List::stream).sorted(OVERALL_ORDER).toList();
            for (int position = 0; position < ordered.size(); position++)
                overallPlaces.put(ordered.get(position).registration(), position + 1);
            qualified = Set.copyOf(ordered.stream().limit(stage.advanceTotal()).map(Standing::registration).toList());
        }
        if (overall && qualified.size() != stage.advanceTotal())
            throw conflict("晋级名单人数与本轮全场名额不符");
        Map<Long, Integer> finalTeamOrder = new HashMap<>();
        if (finalRound && seating.settings(event) != null) {
            var order = stages.selectFinalTeamOrder(stage.id());
            for (int i = 0; i < order.size(); i++) finalTeamOrder.put(order.get(i), i);
        }
        for (EventTableRow table : tables) {
            List<Standing> scores = finalOrder(scoresByDesk.get(table.id()), stage.checkThreshold());
            if (!finalTeamOrder.isEmpty()) scores = scores.stream()
                .sorted(Comparator.comparingInt(score -> finalTeamOrder.getOrDefault(score.registration(), Integer.MAX_VALUE)))
                .toList();
            for (int index = 0; index < scores.size(); index++) {
                Standing standing = scores.get(index);
                boolean advanced = teamRound || overall
                    ? qualified.contains(standing.registration())
                    : index < table.advanceCount();
                if (advanced) advancing.add(new DrawEntry(standing.registration(), standing.snapshot()));
                stages.insertStanding(new EventStageStandingRow(event, stage.id(), standing.registration(),
                    index + 1, overallPlaces.get(standing.registration()), standing.points(), standing.ranks().toString(), standing.last(),
                    teamRound ? TEAM_TIE_BREAK
                        : overall ? POINTS_TIE_BREAK + " → 报名编号"
                        : stage.checkThreshold() == null ? POINTS_TIE_BREAK : CHECK_TIE_BREAK,
                    advanced));
                if (finalRound) {
                    stages.insertFinalResult(event, standing.registration(), index + 1, standing.points(), actor);
                }
            }
        }
        stages.complete(stage.id());
        if (advancing.isEmpty()) {
            rewards.lockAtStart(event);
            rewards.createPayouts(event);
            events.publishResults(event);
        } else {
            draws.drawNext(event, stage.version(), stage.number() + 1, advancing);
        }
    }

    /** 团队赛取整队总分前 quota 的队，再展开成选手。 */
    private static int teamQuota(EventStageRow stage, List<EventTableRow> tables, int members) {
        return (stage.advanceTotal() != null ? stage.advanceTotal()
            : tables.stream().mapToInt(EventTableRow::advanceCount).sum()) / members;
    }

    private Set<Long> teamQualifiers(long event, EventStageRow stage, List<EventTableRow> tables) {
        int quota = teamQuota(stage, tables, events.selectTeamSize(event));
        return Set.copyOf(stages.selectTeamQualifiers(stage.id(), quota, event));
    }

    // ---------- 弃权补位 ----------

    @Transactional
    public EventSeatReplacement replaceAbsent(long id, long desk, long seat, String authorization) {
        long actor = accounts.requirePlayer(authorization).id();
        EventStateRow event = event(id, true);
        if (!accounts.canManageEvent(actor, event.organizer()))
            throw forbidden("仅主办方或协办管理员可判定弃权和补位");
        return vacateSeat(id, desk, seat, actor, event, false);
    }

    // 详情读取不锁候补队列。提交时仍在事务内重新校验桌位、报分和实际递补人。
    Withdrawal withdrawalPolicy(long id, long actor) {
        var current = stage(id).orElse(null);
        var assignment = seats.selectCurrentAssignment(id, actor);
        if (current == null) return new Withdrawal(false, "弃权", "当前没有可退出的轮次。");
        if (assignment == null) {
            Long draw = current.number() == 1 && seating.awaitingSeats(current.id())
                ? seating.publishedDraw(current.id()) : null;
            if (draw == null || seating.registration(draw, actor) == null || seating.reportingStarted(draw))
                return new Withdrawal(false, "弃权", "当前轮次没有可退出的席位。");
        } else if (games.hasStartedReporting(assignment.desk())) {
            return new Withdrawal(false, "弃权", "本桌已开始报分，无法自行弃权。如有突发情况请联系主办方。");
        }
        if (current.number() > 1) {
            if (events.isTeamAdvancement(id))
                return new Withdrawal(false, "弃权", "按团队总分晋级后需整队递补，请联系主办方。");
            return new Withdrawal(true, "弃权", "按上一轮全场淘汰选手总积分及同分规则顺延，再使用管理方添加或已接受邀请的替补。无人可补时保留席位。");
        }
        if (seats.hasWaitlistedCandidate(id))
            return new Withdrawal(true, "弃权", "退出后由首轮候补按顺序补位，你将失去本场参赛资格。");
        if (assignment == null || event(id, false).started() || current.advanceTotal() != null
            || !seats.canVacateWithoutCandidate(assignment.desk(), id))
            return new Withdrawal(false, "弃权", "暂无有效候补，请联系主办方安排补位。");
        return new Withdrawal(true, "弃权", "暂无候补，退出后本桌人数将减少。");
    }

    /** 已分桌的选手自行弃权：找最新一轮的桌位，再走同一套补位逻辑。 */
    @Transactional
    public void withdrawFromDraw(long id, long actor) {
        EventStateRow state = event(id, true);
        var assignment = seats.selectCurrentAssignment(id, actor);
        if (assignment == null) {
            var current = stage(id).orElseThrow(() -> conflict("未找到当前轮次"));
            if (current.number()!=1 || !REPORTABLE_STATE.contains(state.state()) || !seating.awaitingSeats(current.id()))
                throw conflict("未找到当前轮可弃权的桌位");
            Long draw = seating.publishedDraw(current.id());
            Long registration = draw == null ? null : seating.registration(draw, actor);
            if (registration == null || seating.reportingStarted(draw)) throw conflict("当前无法弃权");
            var replacement = seats.selectWaitlistedCandidate(id);
            if (replacement == null) throw conflict("暂无有效候补，请联系主办方添加替补");
            seats.removeRegistration(registration);
            seats.confirmCandidate(registration, replacement.id());
            seats.insertDrawEntry(draw, id, replacement.id(), replacement.gameId());
            audits.insertEventAction(actor, id, "event.registration_withdrawn", Long.toString(registration));
            socket.changedAfterCommit("events", id);
            return;
        }
        vacateSeat(id, assignment.desk(), assignment.seat(), actor, state, true);
    }

    private EventSeatReplacement vacateSeat(long id, long desk, long seat, long actor, EventStateRow event, boolean self) {
        EventStageRow current = checkCurrent(id, desk, 1, event, false);
        if (games.hasStartedReporting(desk)) throw conflict("只允许在本桌开始报分前弃权或补位");
        boolean afterAdvancement = current.number() > 1;
        if (afterAdvancement && events.isTeamAdvancement(id))
            throw conflict("按团队总分晋级的赛制需要整队递补");
        EventVacantSeatRow absent = seats.selectActiveSeat(seat, desk);
        if (absent == null) throw conflict("该桌位已变更，请刷新后重试");

        EventCandidateRow candidate = afterAdvancement
            ? nextEliminatedPlayer(id, current.number() - 1, absent.draw()) : null;
        boolean fromWaitlist = candidate == null;
        if (fromWaitlist) candidate = afterAdvancement
            ? seats.selectInvitedCandidate(id) : seats.selectWaitlistedCandidate(id);
        if (candidate == null) {
            if (afterAdvancement) throw conflict("暂无符合条件的淘汰选手或赛事替补，桌位未变更");
            if (event.started()) throw conflict("暂无有效候补，未执行弃权补位");
            if (current.advanceTotal() != null || !seats.canVacateWithoutCandidate(desk, id))
                throw conflict("当前赛制需要候补补位才能移除该选手");
        }

        if (seats.vacate(seat) != 1)
            throw conflict("座位已变更或入座时间异常，请刷新后重试，仍失败请联系管理员");
        seats.removeRegistration(absent.registration());
        socket.changedAfterCommit("events", id);
        if (candidate == null) {
            seats.shrinkTable(desk);
            audits.insertAbsentRemovedAudit(actor, id, Long.toString(id),
                self ? "选手自行弃权" : "开赛前确认无法参赛",
                absent.registration(), absent.number(), desk);
            return new EventSeatReplacement(absent.name(), null, absent.number());
        }
        // 候补需要转正并继承战队。已参赛的淘汰选手保留原报名记录。
        if (fromWaitlist) seats.confirmCandidate(absent.registration(), candidate.id());
        seats.insertDrawEntry(absent.draw(), id, candidate.id(), candidate.gameId());
        seats.insertSeat(absent.draw(), desk, absent.number(), candidate.id());
        audits.insertAbsentReplacedAudit(actor, id, Long.toString(id),
            self ? "选手自行弃权" : "选手未就位",
            absent.registration(), absent.number(), desk, candidate.id(), absent.number());
        return new EventSeatReplacement(absent.name(), candidate.name(), absent.number());
    }

    private EventCandidateRow nextEliminatedPlayer(long event, int priorRound, long draw) {
        Long priorStage = stages.selectCompletedId(event, priorRound);
        if (priorStage == null) return null;
        var candidates = seats.selectEliminatedCandidates(priorStage, draw).stream()
            .collect(Collectors.toMap(EventCandidateRow::id, candidate -> candidate));
        if (candidates.isEmpty()) return null;
        var desks = stages.selectTables(priorStage).stream().map(EventTableRow::id).toList();
        return standingsByTable(desks).values().stream().flatMap(List::stream)
            .filter(standing -> candidates.containsKey(standing.registration()))
            .min(OVERALL_ORDER)
            .map(standing -> candidates.get(standing.registration())).orElse(null);
    }

    // ---------- 内部 ----------

    private void requireSeatEditor(long id, long desk, long seat, long actor, EventStateRow event) {
        Long player = seats.selectSeatPlayer(seat, desk);
        if (player == null) throw notFound("桌位不存在");
        if (actor != player && !accounts.canManageEvent(actor, event.organizer()) && !seats.isCaptain(desk, id, actor))
            throw forbidden("仅本桌队长、主办方或协办管理员可代登记名次");
    }

    private EventStageRow checkCurrent(long event, long desk, int number, EventStateRow state) {
        return checkCurrent(event, desk, number, state, true);
    }

    private EventStageRow checkCurrent(long event, long desk, int number, EventStateRow state, boolean requireStarted) {
        if ((requireStarted && !state.started()) || !REPORTABLE_STATE.contains(state.state()))
            throw conflict("当前赛事不能报分");
        EventStageRow current = stage(event).orElseThrow(() -> conflict("赛事尚未分桌"));
        if (requireStarted && seating.awaitingSeats(current.id())) throw conflict("本轮还有选手未入座");
        if (requireStarted && current.scheduledStart() != null
            && current.scheduledStart().toInstant(ZoneOffset.UTC).isAfter(Instant.now()))
            throw conflict("本轮尚未到开赛时间");
        var tables = stages.selectTables(current.id());
        if (current.rotationEvery() != null && number > 1) {
            var ids = tables.stream().map(EventTableRow::id).toList();
            if (waitingForTables(current, number, firstPending(ids, nextGames(ids))))
                throw conflict("请等待所有桌确认后再开始下一局");
        }
        if (tables.stream().noneMatch(table -> table.id() == desk)
            || nextGame(desk) != number || !readyForGame(current, desk, number))
            throw conflict("该桌局已结束或已推进");
        return current;
    }

    private static int firstPending(List<Long> ids, Map<Long, Integer> next) {
        return ids.stream().mapToInt(id -> next.getOrDefault(id, 1)).min().orElse(1);
    }

    private static boolean waitingForTables(EventStageRow stage, int number, int pending) {
        return stage.rotationEvery() != null && number > pending && (number - 1) % stage.rotationEvery() == 0;
    }

    private boolean readyForGame(EventStageRow stage, long desk, int number) {
        if (stage.advanceTotal() != null) return !stage.status().equals("completed") && number <= stage.limit();
        return readyForGame(stage, number, standings(desk));
    }

    private boolean readyForGame(EventStageRow stage, int number, List<Standing> scores) {
        if (stage.status().equals("completed")) return false;
        if (stage.limit() == null) return scores.stream().noneMatch(s -> s.points() >= stage.threshold());
        return number <= stage.limit() && (stage.checkThreshold() == null
            || checkWinner(scores, stage.checkThreshold()).isEmpty());
    }

    /** 决赛里「听牌后吃到第一」即提前获胜。 */
    private static Optional<Standing> checkWinner(List<Standing> scores, int threshold) {
        return scores.stream().filter(score -> score.last() == 1
            && score.points() - score.games().getLast().points() >= threshold).findFirst();
    }

    /** 有人提前获胜时把他提到第一名，其余顺序不变。 */
    private static List<Standing> finalOrder(List<Standing> scores, Integer threshold) {
        if (threshold == null) return scores;
        var winner = checkWinner(scores, threshold);
        if (winner.isEmpty()) return scores;
        var ordered = new ArrayList<>(scores);
        ordered.remove(winner.get());
        ordered.addFirst(winner.get());
        return ordered;
    }

    private EventStateRow event(long id, boolean lock) {
        EventStateRow row = events.selectState(id, lock);
        if (row == null) throw notFound("赛事不存在");
        return row;
    }

    private Optional<EventStageRow> stage(long id) {
        return Optional.ofNullable(stages.selectCurrent(id));
    }

    private int nextGame(long desk) {
        return games.selectNextGame(desk);
    }

    private List<Standing> standings(long desk) {
        return standingsByTable(List.of(desk)).getOrDefault(desk, List.of());
    }

    // ---- 批量查询：详情与历史页按桌循环时用，避免每桌一次往返 ----

    private Map<Long, Integer> nextGames(List<Long> desks) {
        if (desks.isEmpty()) return Map.of();
        Map<Long, Integer> result = new HashMap<>();
        games.selectNextGames(desks).forEach(row -> result.put(row.desk(), row.nextGame()));
        return result;
    }

    private Set<Long> desksWithPlayer(List<Long> desks, long actor) {
        if (desks.isEmpty()) return Set.of();
        return Set.copyOf(seats.selectDesksWithPlayer(desks, actor));
    }

    private Map<Long, List<RankClaim>> rankClaims(List<Long> desks) {
        if (desks.isEmpty()) return Map.of();
        Map<Long, List<RankClaim>> claims = new HashMap<>();
        games.selectOpenRankClaims(desks).forEach(row ->
            claims.computeIfAbsent(row.desk(), key -> new ArrayList<>())
                .add(new RankClaim(row.seatId(), row.rank())));
        return claims;
    }

    private Map<Long, List<EventRawSeatRow>> seatRows(List<Long> desks) {
        if (desks.isEmpty()) return Map.of();
        Map<Long, List<EventRawSeatRow>> result = new HashMap<>();
        seats.selectSeats(desks).forEach(row ->
            result.computeIfAbsent(row.desk(), key -> new ArrayList<>()).add(row));
        return result;
    }

    /**
     * 按桌按选手聚合已确认的成绩，再按「总分 → 各局最佳名次序列 → 最后一局」排序。
     * 行已按局号升序取回，所以每个选手的最后一局就是列表末位。
     */
    private Map<Long, List<Standing>> standingsByTable(List<Long> desks) {
        if (desks.isEmpty()) return Map.of();
        Map<Long, Map<Long, List<EventGameRankRow>>> byTable = new HashMap<>();
        for (EventGameRankRow row : games.selectConfirmedRanks(desks)) {
            byTable.computeIfAbsent(row.desk(), key -> new LinkedHashMap<>())
                .computeIfAbsent(row.registration(), key -> new ArrayList<>()).add(row);
        }
        Map<Long, List<Standing>> result = new HashMap<>();
        byTable.forEach((desk, byPlayer) -> result.put(desk, byPlayer.values().stream()
            .map(rows -> new Standing(
                rows.getFirst().registration(),
                rows.getFirst().snapshot(),
                rows.stream().mapToInt(EventGameRankRow::points).sum(),
                rows.stream().map(EventGameRankRow::rank).sorted().toList(),
                rows.getLast().rank(),
                rows.stream()
                    .map(row -> new EventScoreGameResult(row.game(), row.rank(), row.points(), row.originalTable()))
                    .toList()))
            .sorted(STANDING_ORDER)
            .toList()));
        return result;
    }

    /** 名次序列逐档比较：先把各局名次升序排好，再按数组字典序比。 */
    private static int compareRanks(List<Integer> a, List<Integer> b) {
        return Arrays.compare(a.stream().mapToInt(Integer::intValue).toArray(),
            b.stream().mapToInt(Integer::intValue).toArray());
    }

    private static ResponseStatusException conflict(String reason) {
        return Problems.of(HttpStatus.CONFLICT, reason);
    }

    private static ResponseStatusException forbidden(String reason) {
        return Problems.of(HttpStatus.FORBIDDEN, reason);
    }

    private static ResponseStatusException notFound(String reason) {
        return Problems.of(HttpStatus.NOT_FOUND, reason);
    }
}
