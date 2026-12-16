package cn.jiuguan.service;

import cn.jiuguan.common.Player;
import cn.jiuguan.EventScoreSocket;
import cn.jiuguan.common.Problems;
import cn.jiuguan.common.RecruitingCarConflict;
import cn.jiuguan.dto.CarCreate;
import cn.jiuguan.dto.CarDetail;
import cn.jiuguan.dto.CarHistoryView;
import cn.jiuguan.dto.CarInvitationView;
import cn.jiuguan.dto.CarInviteRequest;
import cn.jiuguan.dto.CarMemberView;
import cn.jiuguan.dto.CarRankReport;
import cn.jiuguan.dto.CarRecruitmentRequest;
import cn.jiuguan.dto.CarRefreshVersion;
import cn.jiuguan.dto.CarRoundView;
import cn.jiuguan.dto.CarScoreView;
import cn.jiuguan.dto.CarView;
import cn.jiuguan.entity.CarInvitation;
import cn.jiuguan.entity.CarMember;
import cn.jiuguan.entity.CarRound;
import cn.jiuguan.entity.CarSession;
import cn.jiuguan.mapper.AppUserMapper;
import cn.jiuguan.mapper.AuditEventMapper;
import cn.jiuguan.mapper.CarDailySequenceMapper;
import cn.jiuguan.mapper.CarInvitationMapper;
import cn.jiuguan.mapper.CarMemberMapper;
import cn.jiuguan.mapper.CarRoundMapper;
import cn.jiuguan.mapper.CarRoundPlayerMapper;
import cn.jiuguan.mapper.CarSessionMapper;
import cn.jiuguan.mapper.model.CarInvitationRow;
import cn.jiuguan.mapper.model.CarMemberRow;
import cn.jiuguan.mapper.model.CarRow;
import cn.jiuguan.mapper.model.CarScoreRow;
import cn.jiuguan.mapper.model.CurrentRound;
import cn.jiuguan.mapper.model.LockedCar;
import cn.jiuguan.mapper.model.PendingInvitation;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 车队：发车、上车、邀请、锁车、逐局报分、队长确认、下一局、解散。
 *
 * <p>所有写操作都先 {@link #lock(long)} 锁住车队行，再读最新成员名单和当前局；
 * 「一人同时只能在一辆进行中的车队」靠给玩家行加锁串行化。
 */
@Service
public class CarService {
    private static final ZoneId BEIJING = ZoneId.of("Asia/Shanghai");
    /** 满 8 人才算一局登记完整；酒馆战棋固定 8 人一局，这是赛制规则而不是可配置容量。 */
    private static final int SCORECARD_SIZE = 8;

    private final CarSessionMapper sessions;
    private final CarMemberMapper members;
    private final CarRoundMapper rounds;
    private final CarRoundPlayerMapper players;
    private final CarInvitationMapper invitations;
    private final CarDailySequenceMapper dailySequences;
    private final AuditEventMapper audits;
    private final AppUserMapper users;
    private final AccountService accounts;
    private final PlayerAchievementService achievements;
    private final EventScoreSocket socket;

    public CarService(CarSessionMapper sessions, CarMemberMapper members, CarRoundMapper rounds,
                      CarRoundPlayerMapper players, CarInvitationMapper invitations,
                      CarDailySequenceMapper dailySequences, AuditEventMapper audits, AppUserMapper users,
                      AccountService accounts, PlayerAchievementService achievements,
                      EventScoreSocket socket) {
        this.sessions = sessions;
        this.members = members;
        this.rounds = rounds;
        this.players = players;
        this.invitations = invitations;
        this.dailySequences = dailySequences;
        this.audits = audits;
        this.users = users;
        this.accounts = accounts;
        this.achievements = achievements;
        this.socket = socket;
    }

    // ---------- 查询 ----------

    public List<CarView> list() {
        return sessions.selectRecruiting().stream().map(CarService::toView).toList();
    }

    public List<CarView> myLockedCars(String authorization) {
        long player = accounts.requirePlayer(authorization).id();
        return sessions.selectLockedForPlayer(player).stream().map(CarService::toView).toList();
    }

    public List<CarView> myActiveCars(String authorization) {
        long player = accounts.requirePlayer(authorization).id();
        return sessions.selectActiveForPlayer(player).stream().map(CarService::toView).toList();
    }

    public List<CarView> myHistory(String authorization, Long before) {
        long player = accounts.requirePlayer(authorization).id();
        return sessions.selectPastCars(player, before).stream().map(CarService::toView).toList();
    }

    public CarRefreshVersion refreshVersion(long id) {
        var row = sessions.selectRefreshVersion(id);
        if (row == null) throw notFound("车队不存在");
        return new CarRefreshVersion(row.revision(), row.status());
    }

    @Transactional(readOnly = true, isolation = org.springframework.transaction.annotation.Isolation.REPEATABLE_READ)
    public CarDetail detail(long id, String authorization) {
        CarRow row = sessions.selectRow(id);
        if (row == null) throw notFound("车队不存在");
        List<CarMemberRow> memberRows = members.selectActiveMembers(id);
        CurrentRound current = current(id);
        Long viewer = authorization == null ? null : accounts.requirePlayer(authorization).id();
        boolean canReadDraft = viewer != null && activeMember(id, viewer);
        boolean leftThisRound = viewer != null && !canReadDraft && current.status().equals("open")
            && players.existsRequestedLeave(current.id(), viewer);
        boolean scoringEnabled = row.status().equals("locked")
            && (memberRows.size() == SCORECARD_SIZE || pendingDepartures(current));
        boolean confirmed = current.status().equals("confirmed");
        List<CarScoreView> scores = confirmed || (scoringEnabled && canReadDraft)
            ? players.selectScores(current.id()).stream().map(score -> toView(score, confirmed)).toList()
            : List.of();
        boolean automaticallyDisbanded = row.status().equals("disbanded")
            && audits.existsCarAction(id, "car.idle_disbanded");
        Instant autoConfirmAt = scoringEnabled && canReadDraft && current.status().equals("open")
            ? scorecardDeadline(current.id()) : null;
        boolean autoConfirmedAndDisbanded = row.status().equals("disbanded") && confirmed
            && rounds.selectAutomaticallyConfirmed(current.id());
        String roster = sessions.rosterVersion(id);
        return new CarDetail(toView(row),
            memberRows.stream().map(member -> new CarMemberView(member.id(), member.displayName(), member.membershipId())).toList(),
            toView(current), scores, scoringEnabled,
            achievements.badges(memberRows.stream().map(CarMemberRow::id).toList(), false),
            automaticallyDisbanded, autoConfirmAt, autoConfirmedAndDisbanded, leftThisRound, roster,
            current.status().equals("open") && sessions.hasScores(current.id()),
            ActionSnapshot.car(current.id(), current.status(), roster, scores));
    }

    public List<CarHistoryView> history(long id) {
        return sessions.selectHistory(id).stream()
            .map(row -> new CarHistoryView(row.roundNo(), row.playerId(), row.displayName(), row.rank(), row.points()))
            .toList();
    }

    public List<CarInvitationView> inbox(String authorization) {
        long actor = accounts.requirePlayer(authorization).id();
        return invitations.selectByInvitee(actor).stream().map(CarService::toView).toList();
    }

    @Transactional(readOnly = true)
    public List<CarInvitationView> sent(long id, String authorization) {
        long actor = accounts.requirePlayer(authorization).id();
        Long captain = sessions.selectCaptainId(id);
        if (captain == null) throw notFound("车队不存在");
        if (captain != actor) throw forbidden("仅队长可查看邀请记录");
        return invitations.selectByCar(id).stream().map(CarService::toView).toList();
    }

    // ---------- 发车与上车 ----------

    @Transactional
    public CarDetail create(CarCreate input, String authorization) {
        var actor = accounts.requireGameId(authorization);
        lockPlayer(actor.id());
        requireNoOtherActiveCar(actor.id(), 0);
        Instant now = Instant.now();
        long number = reserveDailyNumber(now);
        String title = input.title() == null ? "" : input.title().strip();
        if (title.isEmpty()) title = "车" + number;

        var car = new CarSession();
        car.setCaptainId(actor.id());
        car.setTitle(title);
        car.setNotes(input.notes() == null ? "" : input.notes().strip());
        car.setVoicePreference(input.voicePreference() == null ? "any" : input.voicePreference());
        car.setStartsAt(input.startsAt() == null ? null : LocalDateTime.ofInstant(input.startsAt(), ZoneOffset.UTC));
        car.setCapacity(input.capacity() == null ? SCORECARD_SIZE : input.capacity());
        car.setCreatedAt(LocalDateTime.ofInstant(now, ZoneOffset.UTC));
        sessions.insert(car);

        addMember(car.getId(), actor.id());
        startRound(car.getId(), 1);
        audit(car.getId(), actor.id(), "car.created");
        return detail(car.getId(), authorization);
    }

    @Transactional
    public void join(long id, String authorization) {
        var actor = accounts.requireGameId(authorization);
        var car = lock(id);
        joinLocked(id, actor, car);
        invitations.acceptPending(id, actor.id());
    }

    private void joinLocked(long id, Player actor, LockedCar car) {
        if (activeMember(id, actor.id())) return;
        if (!car.status().equals("recruiting")) throw conflict("当前车队未开放招募");
        if (members.countActive(id) >= car.capacity()) throw conflict("车队已满");
        lockPlayer(actor.id());
        requireNoOtherActiveCar(actor.id(), id);
        long membership = addMember(id, actor.id());
        CurrentRound current = current(id);
        if (current.status().equals("open")) {
            players.upsertForJoin(current.id(), id, membership, actor.id(), actor.gameId());
        }
        audit(id, actor.id(), "car.joined");
    }

    @Transactional
    public void invite(long id, CarInviteRequest input, String authorization) {
        var actor = accounts.requireGameId(authorization);
        var car = lock(id);
        requireCaptain(car, actor.id());
        if (!car.status().equals("recruiting")) throw conflict("请先开放招募再邀请");
        String gameId = AccountService.validateGameId(input.gameId());
        Long invitee = users.selectIdByGameId(gameId);
        if (invitee == null) throw notFound("未找到该战网 ID 对应的玩家");
        if (activeMember(id, invitee)) throw conflict("该玩家已在车队中");
        if (invitations.existsPending(id, invitee)) return;

        var invitation = new CarInvitation();
        invitation.setCarId(id);
        invitation.setInviterId(actor.id());
        invitation.setInviteeId(invitee);
        invitations.insert(invitation);
        audit(id, actor.id(), "car.invited", Long.toString(invitation.getId()));
    }

    @Transactional
    public void respond(long inviteId, String decision, String authorization) {
        var actor = accounts.requirePlayer(authorization);
        PendingInvitation invitation = invitations.selectPending(inviteId);
        if (invitation == null) throw notFound("邀请不存在");
        if (invitation.invitee() != actor.id()) throw forbidden("仅受邀玩家可处理");
        var car = lock(invitation.carId());
        // 加锁后重读状态：读锁前的状态可能已经被别的请求改过。
        String current = invitations.selectStatus(inviteId);
        boolean accept = decision.equals("accept");
        String desired = accept ? "accepted" : "declined";
        if (current.equals(desired)) return;
        if (!current.equals("pending")) throw conflict("邀请已经处理或失效");
        if (accept) {
            if (actor.gameId() == null) throw forbidden("请先登记国服游戏 ID");
            joinLocked(invitation.carId(), actor, car);
        }
        invitations.resolve(inviteId, desired);
        audit(invitation.carId(), actor.id(), "car.invitation_" + desired, Long.toString(inviteId));
    }

    private void requireRoster(long id, CurrentRound current, Long roundId, String version) {
        if (roundId == null || !roundId.equals(current.id()) || !sessions.rosterVersion(id).equals(version))
            throw conflict("车队或局次已变化，请刷新或更新客户端后重试");
    }

    // ---------- 招募与成员 ----------

    @Transactional
    public void recruitment(long id, CarRecruitmentRequest input, String authorization) {
        var actor = accounts.requireGameId(authorization);
        var car = lock(id);
        requireCaptain(car, actor.id());
        var current = current(id);
        requireRoster(id, current, input.roundId(), input.carVersion());
        if (!input.locked() && current.status().equals("open") && sessions.hasScores(current.id()))
            throw conflict("本局已报分，请先确认成绩");
        if (!input.locked() && pendingDepartures(current))
            throw conflict("已有成员下车，请先填齐并确认本局成绩");
        if (!input.locked() && car.status().equals("locked") && !canReopen(id))
            throw conflict("车队中有成员已在其他进行中的车队，请先协调退出后再开放招募");
        String status = input.locked() ? "locked" : "recruiting";
        sessions.updateRecruitment(id, status);
        audit(id, actor.id(), input.locked() ? "car.locked" : "car.reopened");
    }

    @Transactional
    public void remove(long id, long playerId, Long membershipId, Long roundId, String carVersion, String authorization) {
        var actor = accounts.requireGameId(authorization);
        var car = lock(id);
        if (actor.id() != playerId) requireCaptain(car, actor.id());
        boolean voluntary = actor.id() == playerId;
        boolean captainLeaving = voluntary && playerId == car.captainId();
        CurrentRound current = current(id);
        Long activeId = members.selectActiveMembershipId(id, playerId);
        if (activeId == null) return;
        requireRoster(id, current, roundId, carVersion);
        if (!voluntary && current.status().equals("open") && sessions.hasScores(current.id()))
            throw conflict("本局已报分，请先确认成绩");
        if (!activeId.equals(membershipId))
            throw conflict("上车记录已变更，请刷新或更新客户端后重试");
        requireActive(car);
        boolean scoringMember = current.status().equals("open") && scoringEnabled(id, car);
        if (playerId == car.captainId() && (!voluntary || !scoringMember || scorecardDeadline(current.id()) != null))
            throw conflict("队长请确认本局后解散车队");
        // 自己下车且本局正在报分：释放车位，但保留本局已登记的名次。
        boolean retainScore = voluntary && scoringMember;
        if (scoringMember) {
            if (!voluntary && pendingDepartures(current))
                throw conflict("已有成员下车，请先填齐并确认本局成绩");
            if (retainScore) {
                if (!players.existsReported(current.id(), playerId))
                    throw conflict("请先登记自己的本局名次再下车");
                if (captainLeaving && !players.existsSelfReported(current.id(), playerId))
                    throw conflict("队长请先亲自登记自己的本局名次再下车");
                players.requestLeave(current.id(), playerId);
            }
        }
        if (members.leave(id, playerId, activeId, voluntary ? "voluntary" : "removed", actor.id()) != 1)
            throw conflict("上车记录已变更，请刷新后重试");
        sessions.touchRecruitmentActivity(id);
        if (current.status().equals("open") && !retainScore) players.exclude(current.id(), playerId);
        if (car.status().equals("locked") && !retainScore && canReopen(id))
            sessions.updateStatus(id, "recruiting");
        if (captainLeaving) {
            Long successor = members.selectSuccessor(id);
            if (successor == null) throw conflict("暂无可接任的成员，请先确认本局");
            if (sessions.transferCaptain(id, playerId, successor) != 1)
                throw conflict("队长已变更，请刷新后重试");
            audits.insertCarAction(playerId, "car.captain_transferred", successor.toString(), id);
        }
        audit(id, actor.id(), voluntary ? "car.left" : "car.member_removed", Long.toString(playerId));
    }

    // ---------- 报分与推进 ----------

    @Transactional
    public void report(long id, long roundId, long playerId, CarRankReport input, String authorization) {
        var actor = requireOpenScorecard(id, roundId, authorization);
        requireScoreVersion(roundId, playerId, input.version());
        if (players.existsRankTaken(roundId, input.rank(), playerId))
            throw conflict("该名次已被其他玩家登记，请刷新成绩后选择空余名次");
        boolean captainAlreadyLeft = players.canAutoConfirmOnReport(roundId, playerId);
        if (players.insertRankAudit(actor.id(), input.rank(), roundId, playerId) == 0)
            throw notFound("该玩家不在本局有效名单");
        players.updateRank(actor.id(), input.rank(), roundId, playerId);
        if (captainAlreadyLeft && scorecardDeadline(roundId) != null) {
            finishAutomatically(id, current(id), "队长报分后提前下车，全员登记完成后系统确认成绩并解散车队");
            return;
        }
        socket.changedAfterCommit("cars", id);
    }

    @Transactional
    public void clearRank(long id, long roundId, long playerId, int rank, long version, String authorization) {
        var actor = requireOpenScorecard(id, roundId, authorization);
        requireScoreVersion(roundId, playerId, version);
        if (players.clearRank(roundId, playerId, rank) == 0) throw conflict("名次已变化，请刷新后重试");
        players.insertRankClearedAudit(actor.id(), roundId, playerId, id, rank);
        socket.changedAfterCommit("cars", id);
    }

    private void requireScoreVersion(long roundId, long playerId, long expected) {
        Long version = players.selectScoreVersion(roundId, playerId);
        if (version == null) throw notFound("该玩家不在本局有效名单");
        if (version != expected) throw conflict("该玩家的名次已更新，请查看最新成绩后重新操作");
    }

    private Player requireOpenScorecard(long id, long roundId, String authorization) {
        var actor = accounts.requireGameId(authorization);
        var car = lock(id);
        requireActive(car);
        if (!activeMember(id, actor.id())) throw forbidden("仅车队成员可登记成绩");
        CurrentRound current = current(id);
        if (current.id() != roundId || !current.status().equals("open")) throw conflict("该局已锁定或已推进");
        if (!scoringEnabled(id, car)) throw conflict("满 8 人并锁车后可登记成绩");
        return actor;
    }

    @Transactional
    public CarRoundView confirm(long id, long roundId, String authorization, String snapshot) {
        var actor = accounts.requireGameId(authorization);
        var car = lock(id);
        requireCaptain(car, actor.id());
        CurrentRound current = current(id);
        if (current.id() != roundId) throw conflict("该局已推进");
        if (current.status().equals("confirmed")) return toView(current);
        if (!scoringEnabled(id, car)) throw conflict("满 8 人并锁车后可确认成绩");
        if (scorecardDeadline(roundId) == null) throw conflict("请先登记全员名次，并处理重复名次");
        checkSnapshot(id, car, current, snapshot);
        achievements.confirmCar(roundId, car.captainId(), actor.id());
        members.applyRoundDepartures(roundId);
        if (pendingDepartures(current)) {
            sessions.touchRecruitmentActivity(id);
            if (canReopen(id)) {
                sessions.updateStatus(id, "recruiting");
                audit(id, actor.id(), "car.reopened");
            }
        }
        audit(id, actor.id(), "car.round_confirmed", Long.toString(roundId));
        return toView(new CurrentRound(roundId, current.number(), "confirmed"));
    }

    @Transactional
    public CarRoundView next(long id, long roundId, String authorization) {
        var actor = accounts.requireGameId(authorization);
        var car = lock(id);
        requireCaptain(car, actor.id());
        CurrentRound current = current(id);
        if (current.status().equals("open") && current.number() > 1
            && rounds.existsConfirmed(roundId, id, current.number() - 1)) {
            return toView(current);
        }
        if (current.id() != roundId || !current.status().equals("confirmed")) throw conflict("请先确认当前局");
        if (!scoringEnabled(id, car)) throw conflict("请满 8 人并锁车后再开启报分局");
        CurrentRound next = startRound(id, current.number() + 1);
        audit(id, actor.id(), "car.round_started", Long.toString(next.id()));
        return toView(next);
    }

    @Transactional
    public void disband(long id, long roundId, String authorization, String snapshot) {
        var actor = accounts.requireGameId(authorization);
        var car = lock(id);
        if (car.captainId() != actor.id()) throw forbidden("仅队长可执行");
        CurrentRound current = current(id);
        if (current.id() != roundId) throw conflict("该局已推进");
        if (car.status().equals("disbanded")) return;
        requireActive(car);
        checkSnapshot(id, car, current, snapshot);
        if (current.status().equals("open") && scoringEnabled(id, car)) {
            if (scorecardDeadline(roundId) == null) throw conflict("请先登记全员名次，并处理重复名次");
            achievements.confirmCar(roundId, car.captainId(), actor.id());
            members.applyRoundDepartures(roundId);
            audit(id, actor.id(), "car.round_confirmed", Long.toString(roundId));
            current = new CurrentRound(roundId, current.number(), "confirmed");
        }
        close(id, current, "disbanded");
        audit(id, actor.id(), "car.disbanded");
    }

    // ---------- 运营与定时任务入口 ----------

    /** 由运营后台在已有事务里调用。 */
    public void cancelForModeration(long id, long actor, String reason) {
        var car = lock(id);
        if (car.status().equals("cancelled")) return;
        requireActive(car);
        close(id, current(id), "cancelled");
        audits.insertCarModerationCancelled(actor, id, Long.toString(id), reason, car.status());
    }

    public List<Long> idleRecruitingCars() {
        return sessions.selectIdleRecruiting();
    }

    @Transactional
    public void disbandIdleRecruitment(long id) {
        // 先和上下车、锁车串行化，拿到锁之后再判断一次闲置条件。
        if (sessions.lockById(id) == null) return;
        if (!sessions.isIdleRecruiting(id)) return;
        close(id, current(id), "disbanded");
        audits.insertCarIdleDisbanded(id, Long.toString(id), "招募未满且连续 30 分钟无成员变动");
    }

    public List<Long> carsDueForAutoConfirmation() {
        return players.selectCarsDueForAutoConfirmation();
    }

    @Transactional
    public void autoConfirmAndDisband(long id) {
        var car = lock(id);
        if (!scoringEnabled(id, car)) return;
        CurrentRound current = current(id);
        if (!current.status().equals("open")) return;
        Instant deadline = scorecardDeadline(current.id());
        if (deadline == null || deadline.isAfter(Instant.now())) return;
        finishAutomatically(id, current, "全员名次登记完成后 15 分钟未确认，系统确认成绩并解散车队");
    }

    private void finishAutomatically(long id, CurrentRound current, String reason) {
        achievements.confirmCar(current.id(), sessions.selectCaptainId(id), null);
        members.applyRoundDepartures(current.id());
        close(id, new CurrentRound(current.id(), current.number(), "confirmed"), "disbanded");
        audits.insertCarRoundAutoConfirmed(id, Long.toString(current.id()), reason);
    }

    // ---------- 内部 ----------

    private void close(long id, CurrentRound current, String status) {
        if (current.status().equals("open")) rounds.voidRound(current.id());
        sessions.close(id, status);
        socket.changedAfterCommit("cars", id);
        invitations.expirePending(id);
    }

    private long reserveDailyNumber(Instant now) {
        var day = now.atZone(BEIJING).toLocalDate();
        var start = day.atStartOfDay(BEIJING).withZoneSameInstant(ZoneOffset.UTC).toLocalDateTime();
        var end = day.plusDays(1).atStartOfDay(BEIJING).withZoneSameInstant(ZoneOffset.UTC).toLocalDateTime();
        long existing = sessions.countCreatedBetween(start, end);
        // 种子是「当天已有车队数 + 1」：car_daily_sequences 有 CHECK (last_number > 0)，
        // 当天还没有车队时种子不能是 0。
        dailySequences.reserve(day, existing + 1);
        return dailySequences.selectLastReserved();
    }

    private long addMember(long id, long player) {
        var member = new CarMember();
        member.setCarId(id);
        member.setUserId(player);
        members.insert(member);
        sessions.touchRecruitmentActivity(id);
        return member.getId();
    }

    private CurrentRound startRound(long id, int number) {
        var round = new CarRound();
        round.setCarId(id);
        round.setRoundNo(number);
        rounds.insert(round);
        players.insertForNewRound(round.getId(), id);
        return new CurrentRound(round.getId(), number, "open");
    }

    private LockedCar lock(long id) {
        LockedCar car = sessions.selectForUpdate(id);
        if (car == null) throw notFound("车队不存在");
        return car;
    }

    private CurrentRound current(long id) {
        return rounds.selectCurrent(id);
    }

    private void checkSnapshot(long id, LockedCar car, CurrentRound current, String snapshot) {
        if (snapshot == null || snapshot.isBlank()) throw conflict("请更新小程序或刷新网页后再操作");
        boolean confirmed = current.status().equals("confirmed");
        List<CarScoreView> scores = confirmed || scoringEnabled(id, car)
            ? players.selectScores(current.id()).stream().map(s -> toView(s, confirmed)).toList() : List.of();
        if (!ActionSnapshot.car(current.id(), current.status(), sessions.rosterVersion(id), scores).equals(snapshot))
            throw conflict("成绩或车队状态已变化，请刷新后重新核对");
    }

    private Instant scorecardDeadline(long roundId) {
        return utcInstant(players.selectScorecardDeadline(roundId));
    }

    private boolean pendingDepartures(CurrentRound round) {
        return round.status().equals("open") && players.existsPendingDeparture(round.id());
    }

    private boolean scoringEnabled(long id, LockedCar car) {
        if (!car.status().equals("locked")) return false;
        CurrentRound round = current(id);
        return members.countActive(id) == SCORECARD_SIZE || pendingDepartures(round);
    }

    private boolean activeMember(long id, long player) {
        return members.existsActive(id, player);
    }

    private void lockPlayer(long player) {
        users.selectIdForUpdate(player);
    }

    private void requireNoOtherActiveCar(long player, long exceptCar) {
        Long other = players.selectOtherActiveCar(player, exceptCar);
        if (other != null) throw new RecruitingCarConflict(other);
    }

    private boolean canReopen(long car) {
        List<Long> memberIds = members.selectActiveUserIds(car);
        memberIds.forEach(this::lockPlayer);
        return memberIds.stream().noneMatch(player -> players.selectOtherActiveCar(player, car) != null);
    }

    private void audit(long car, long actor, String action) {
        audit(car, actor, action, Long.toString(car));
    }

    private void audit(long car, long actor, String action, String target) {
        audits.insertCarAction(actor, action, target, car);
        socket.changedAfterCommit("cars", car);
    }

    private static void requireCaptain(LockedCar car, long actor) {
        requireActive(car);
        if (car.captainId() != actor) throw forbidden("仅队长可执行");
    }

    private static void requireActive(LockedCar car) {
        if (car.status().equals("disbanded") || car.status().equals("cancelled")) throw conflict("车队已结束");
    }

    private static CarView toView(CarRow row) {
        return new CarView(row.id(), row.captainId(), row.title(), row.notes(), row.voicePreference(),
            utcInstant(row.startsAt()), row.capacity(), row.status(), row.memberCount());
    }

    private static CarRoundView toView(CurrentRound round) {
        return new CarRoundView(Long.toString(round.id()), round.number(), round.status());
    }

    private static CarScoreView toView(CarScoreRow row, boolean confirmed) {
        return new CarScoreView(row.playerId(), row.displayName(), row.rank(),
            confirmed ? row.points() : null, row.leaving(), row.selfReported(), row.version());
    }

    private static CarInvitationView toView(CarInvitationRow row) {
        return new CarInvitationView(row.id(), row.carId(), row.carTitle(), row.inviter(), row.invitee(),
            row.status(), utcInstant(row.startsAt()));
    }

    private static Instant utcInstant(LocalDateTime time) {
        return time == null ? null : time.toInstant(ZoneOffset.UTC);
    }

    private static org.springframework.web.server.ResponseStatusException conflict(String reason) {
        return Problems.of(HttpStatus.CONFLICT, reason);
    }

    private static org.springframework.web.server.ResponseStatusException forbidden(String reason) {
        return Problems.of(HttpStatus.FORBIDDEN, reason);
    }

    private static org.springframework.web.server.ResponseStatusException notFound(String reason) {
        return Problems.of(HttpStatus.NOT_FOUND, reason);
    }
}
