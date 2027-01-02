package cn.jiuguan.service;

import cn.jiuguan.common.Player;
import cn.jiuguan.dto.EventTeam;
import cn.jiuguan.dto.EventTemplate;
import cn.jiuguan.EventScoreSocket;
import cn.jiuguan.common.Problems;
import cn.jiuguan.dto.EventCancelRequest;
import cn.jiuguan.dto.EventChampionTeam;
import cn.jiuguan.dto.EventCreate;
import cn.jiuguan.dto.EventDetail;
import cn.jiuguan.dto.EventDrawRound;
import cn.jiuguan.dto.EventEditRequest;
import cn.jiuguan.dto.EventInviteReply;
import cn.jiuguan.dto.EventJoin;
import cn.jiuguan.dto.EventRefundRequest;
import cn.jiuguan.dto.EventRefreshVersion;
import cn.jiuguan.dto.EventRegistrant;
import cn.jiuguan.dto.EventRegistrationResult;
import cn.jiuguan.dto.EventReserveInvitation;
import cn.jiuguan.dto.EventReserveCandidate;
import cn.jiuguan.dto.EventReserveAdd;
import cn.jiuguan.dto.EventReserveInviteRequest;
import cn.jiuguan.dto.EventSeat;
import cn.jiuguan.dto.EventSponsor;
import cn.jiuguan.dto.EventSponsorRequest;
import cn.jiuguan.dto.EventTable;
import cn.jiuguan.dto.EventTeamStanding;
import cn.jiuguan.dto.EventView;
import cn.jiuguan.entity.Event;
import cn.jiuguan.entity.EventRuleVersion;
import cn.jiuguan.entity.EventSponsorship;
import cn.jiuguan.mapper.AppUserMapper;
import cn.jiuguan.mapper.AuditEventMapper;
import cn.jiuguan.mapper.CommunityPrizePoolMapper;
import cn.jiuguan.mapper.EventDrawViewMapper;
import cn.jiuguan.mapper.EventMapper;
import cn.jiuguan.mapper.EventRegistrationMapper;
import cn.jiuguan.mapper.EventReserveInvitationMapper;
import cn.jiuguan.mapper.EventRuleVersionMapper;
import cn.jiuguan.mapper.EventSponsorshipMapper;
import cn.jiuguan.mapper.model.EventDrawSeatRow;
import cn.jiuguan.mapper.model.EventRegistrantRow;
import cn.jiuguan.mapper.model.EventRow;
import cn.jiuguan.mapper.model.LockedEvent;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

/**
 * 赛事：发布、报名与候补、替补邀请、赞助与奖池、取消与退款。
 *
 * <p>所有写操作先 {@link #lock(long)} 锁住赛事行再读最新状态；
 * 抽签、录分和结算在 {@link EventScoreService} 里，这里只管报名和奖池。
 */
@Service
public class EventService {
    private static final JsonMapper JSON = JsonMapper.builder().build();
    private static final TypeReference<List<String>> MEMBER_LIST = new TypeReference<>() {};
    private static final List<String> EDITABLE_STATUS =
        List.of("registration_open", "draw_pending", "draw_blocked", "drawn");
    private static final List<String> RESCHEDULABLE_SIGNUP =
        List.of("registration_open", "draw_pending", "draw_blocked");
    static final List<String> SPONSORABLE_STATUS =
        List.of("registration_open", "drawn", "draw_blocked");
    private static final List<String> WITHDRAWABLE_STATUS =
        List.of("registration_open", "drawn", "running", "draw_blocked");
    private static final List<String> CANCELLABLE_STATUS =
        List.of("registration_open", "draw_pending", "draw_blocked", "drawn");

    private final EventMapper events;
    private final EventRegistrationMapper registrations;
    private final EventRuleVersionMapper ruleVersions;
    private final EventSponsorshipMapper sponsorships;
    private final CommunityPrizePoolMapper communityPool;
    private final CommunityPrizePoolService communityPoolService;
    private final EventReserveInvitationMapper reserveInvitations;
    private final EventDrawViewMapper drawViews;
    private final AuditEventMapper audits;
    private final AppUserMapper users;
    private final AccountService accounts;
    private final EventTemplateService templates;
    private final EventTeamService teams;
    private final EventDrawService draws;
    private final EventScoreService scores;
    private final PlayerAchievementService achievements;
    private final EventScoreSocket socket;
    private final EventRoundScheduleService roundSchedule;
    private final EventSeatingService seating;

    public EventService(EventMapper events, EventRegistrationMapper registrations,
                        EventRuleVersionMapper ruleVersions, EventSponsorshipMapper sponsorships,
                        CommunityPrizePoolMapper communityPool,
                        CommunityPrizePoolService communityPoolService,
                        EventReserveInvitationMapper reserveInvitations, EventDrawViewMapper drawViews,
                        AuditEventMapper audits, AppUserMapper users, AccountService accounts,
                        EventTemplateService templates, EventTeamService teams, EventScoreService scores,
                        PlayerAchievementService achievements, EventScoreSocket socket,
                        EventRoundScheduleService roundSchedule, EventSeatingService seating, EventDrawService draws) {
        this.events = events;
        this.registrations = registrations;
        this.ruleVersions = ruleVersions;
        this.sponsorships = sponsorships;
        this.communityPool = communityPool;
        this.communityPoolService = communityPoolService;
        this.reserveInvitations = reserveInvitations;
        this.drawViews = drawViews;
        this.audits = audits;
        this.users = users;
        this.accounts = accounts;
        this.templates = templates;
        this.teams = teams;
        this.draws = draws;
        this.scores = scores;
        this.achievements = achievements;
        this.socket = socket;
        this.roundSchedule = roundSchedule;
        this.seating = seating;
    }

    // ---------- 查询 ----------

    public List<EventView> list() {
        return events.selectSummaries().stream().map(EventService::toView).toList();
    }

    public List<EventView> myEvents(String auth, Long before) {
        long player = accounts.requirePlayer(auth).id();
        return events.selectMine(player, before).stream().map(EventService::toView).toList();
    }

    public Map<String,String> myRegistrations(String authorization) {
        long userId = accounts.requirePlayer(authorization).id();
        Map<String,String> statuses = new HashMap<>();
        for (var row : registrations.selectForLobby(userId)) {
            statuses.put(row.getEventId().toString(), row.getStatus());
        }
        return statuses;
    }

    public EventRefreshVersion refreshVersion(long id) {
        var row = events.selectRefreshVersion(id);
        if (row == null) throw notFound("赛事不存在");
        return new EventRefreshVersion(row.revision(), row.status(), row.signupOpen(), row.started(), row.roundReady());
    }

    @Transactional(readOnly = true, isolation = org.springframework.transaction.annotation.Isolation.REPEATABLE_READ)
    public EventDetail detail(long id, String authorization) {
        EventView event = requireSummary(id);
        Long actor = authorization == null ? null : accounts.requirePlayer(authorization).id();
        String mine = actor == null ? null : registration(id, actor);
        boolean manager = accounts.canManageEvent(actor, Long.parseLong(event.organizerId()));
        boolean canEdit = manager && beforeOrganizerEditDeadline(event);
        String issue = event.status().equals("draw_blocked") ? events.selectDrawIssueReason(id) : null;
        List<EventDrawRound> rounds = drawRounds(id);
        var seatView = seating.view(id, actor);
        // 座位查询按轮次升序返回。自由选桌的新一轮尚无人入座时，不能回退显示上一轮。
        List<EventTable> tables = rounds.isEmpty() || seatView != null && seatView.stage() > rounds.getLast().number()
            ? List.of() : rounds.getLast().tables();
        String cancellation = event.status().equals("cancelled") ? events.selectCancellationReason(id) : null;
        List<EventRegistrantRow> registrantRows = registrations.selectRegistrants(id);
        var policy = withdrawal(id, event, actor, mine);
        boolean reserveOpen = events.isReserveSignupOpen(id);
        boolean invitationsOpen = events.isReserveWindowOpen(id);
        var plan = canEdit && reserveOpen && "draw_blocked".equals(event.status())
            ? draws.preview(id, event) : null;
        var times = roundSchedule.times(id);
        return new EventDetail(event, mine, issue, cancellation, tables, rounds,
            registrantRows.stream()
                .map(row -> new EventRegistrant(row.displayName(), row.status(), row.playerId())).toList(),
            achievements.badges(registrantRows.stream().map(EventRegistrantRow::playerId).toList(), true),
            event.teamSize() == null ? List.of() : teams.list(id),
            event.teamSize() == null ? List.of() : teamStandings(id),
            canEdit, editVersion(event), times, roundSchedule.timeline(id, event, times, seatView),
            roundSchedule.canEdit(actor, event.status(), Long.parseLong(event.organizerId())), seatView,
            invitationsOpen, manager && (reserveOpen || invitationsOpen), reserveOpen, plan, policy,
            policy == null ? null : withdrawalVersion(id, actor, policy));
    }

    private String withdrawalVersion(long id, long actor, EventDetail.Withdrawal policy) {
        return ActionSnapshot.digest(registrations.withdrawalState(id, actor) + "|" + policy);
    }

    private EventDetail.Withdrawal withdrawal(long id, EventView event, Long actor, String mine) {
        if (actor == null || !WITHDRAWABLE_STATUS.contains(event.status())) return null;
        if ("waitlisted".equals(mine))
            return new EventDetail.Withdrawal(true, "取消候补", "退出后将失去当前候补顺位。");
        if (!"confirmed".equals(mine)) return null;
        if (List.of("drawn", "running").contains(event.status())) return scores.withdrawalPolicy(id, actor);
        if ("registration_open".equals(event.status()) && event.signupClosesAt().isAfter(java.time.Instant.now()))
            return new EventDetail.Withdrawal(true, "取消报名", "名额将释放，如有候补将按顺序补位。");
        return new EventDetail.Withdrawal(true, "弃权", "退出后将失去本场参赛资格，报名已截止。");
    }

    private List<EventTeamStanding> teamStandings(long id) {
        return drawViews.selectTeamStandings(id).stream()
            .map(row -> new EventTeamStanding(row.stageNo(), row.name(), row.points(), row.qualified()))
            .toList();
    }

    /**
     * 把一次取回的座位行分组成「轮次 → 桌 → 座位」。
     *
     * <p>还没结算的桌要现算晋级名单，同桌只查一次并缓存。
     */
    private List<EventDrawRound> drawRounds(long event) {
        Map<Integer, EventDrawRound> rounds = new LinkedHashMap<>();
        Map<Long, Optional<Set<Long>>> qualifiers = new HashMap<>();
        for (EventDrawSeatRow row : drawViews.selectDrawSeats(event)) {
            boolean complete = "completed".equals(row.stageStatus());
            EventDrawRound round = rounds.computeIfAbsent(row.round(),
                key -> new EventDrawRound(key, complete, new ArrayList<>()));
            List<EventTable> tables = round.tables();
            if (tables.isEmpty() || tables.getLast().number() != row.table()) {
                tables.add(new EventTable(row.table(), row.advanceCount(), row.advanceTotal(), new ArrayList<>()));
            }
            // 结算过的桌直接用落库的晋级标记；没结算的返回 null，前端显示「待定」。
            Boolean advanced = complete && (row.advanceCount() > 0 || row.advanceTotal() != null) && row.advanced() != null ? row.advanced() : null;
            EventSeat seat = new EventSeat(row.seatNo(), row.displayName(), advanced, row.playerId(),
                row.replacement(), row.teamName(), row.captain());
            if (!complete && !row.team() && row.advanceCount() > 0) {
                Optional<Set<Long>> qualified = qualifiers.computeIfAbsent(row.tableId(),
                    desk -> scores.settledTableQualifiers(desk, row.advanceCount(), row.gameLimit()));
                seat = new EventSeat(seat.number(), seat.displayName(),
                    qualified.map(ids -> ids.contains(row.registrationId())).orElse(null),
                    seat.playerId(), seat.replacement(), seat.teamName(), seat.captain());
            }
            tables.getLast().seats().add(seat);
        }
        return List.copyOf(rounds.values());
    }

    // ---------- 发布与修改 ----------

    @Transactional
    public EventDetail create(EventCreate input, String authorization) {
        Player creator = accounts.requireGameId(authorization);
        long actor = creator.id();
        boolean instant = Boolean.TRUE.equals(input.instantEvent()) || input.startsAt() == null;
        Instant now = Instant.now();
        Instant opens = input.signupOpensAt();
        Instant closes = input.signupClosesAt();
        if (instant && closes == null) closes = (opens != null && opens.isAfter(now) ? opens : now).plusSeconds(1800);
        Instant starts = instant ? closes.plusSeconds(1) : input.startsAt();
        if (closes == null || starts == null || !closes.isAfter(now) || !starts.isAfter(closes))
            throw badRequest("报名截止须晚于当前时间，开赛须晚于截止");
        if (opens != null && !opens.isBefore(closes))
            throw badRequest("报名开始须早于报名截止");

        EventTemplate template = templates.allowed(input.templateId(), actor);
        Integer size = template.teamSize();
        if (size != null && (input.capacity() % size != 0 || input.capacity() / size < 2))
            throw badRequest("按模板配置，参赛人数须能整分且至少有两队");
        if (template.singleTable() && input.capacity() != 8)
            throw badRequest("单桌赛须设置 8 个参赛名额");
        boolean overall = template.advanceTotals() != null;
        if (overall && ((input.capacity() % 8 != 0 && (size != null || template.rotationEvery() != null)) || input.capacity() <= Integer.parseInt(template.advanceTotals().split(",")[0])))
            throw badRequest("人数须大于首轮晋级名额，团队赛与轮换赛还须满 8 人桌");
        if (!overall && (template.custom() || template.checkThreshold() != null) && !template.singleTable()
            && (input.capacity() == 8 || !EventTemplateService.canReachFinal(input.capacity(), template.advancePerTable())))
            throw badRequest("该人数和晋级规则无法产生 8 人决赛");
        boolean seatingConfigured = input.seatingMode() != null || input.firstRoundTeamLimit() != null;
        if (seatingConfigured && (size == null || !Set.of("random", "free").contains(
                input.seatingMode() == null ? "" : input.seatingMode())))
            throw badRequest("仅团队赛事可配置随机或自由分桌");
        if (input.firstRoundTeamLimit() != null && (input.firstRoundTeamLimit() > size
                || input.firstRoundTeamLimit() * ((input.capacity() + 7) / 8) < size))
            throw badRequest("首轮每桌同队人数上限无法容纳完整战队");
        boolean together = Boolean.TRUE.equals(template.teammatesTogether());
        if (together && ("free".equals(input.seatingMode())
                || input.firstRoundTeamLimit() != null && input.firstRoundTeamLimit() < size))
            throw badRequest("同队必须同桌的赛制须按战队随机分桌，不能自由选桌或限制队友同桌人数");
        // 默认传入的 random 仅指定如何分桌，不应改变同队同桌模板的晋级规则。
        boolean teamScoring = template.advanceByTeamScore() || (seatingConfigured && !together);
        if (!overall && teamScoring && input.capacity() > 8
            && !EventTemplateService.canReachTeamFinal(input.capacity(), template.advancePerTable(), size))
            throw badRequest("该人数与晋级配额无法让整队晋级至八人决赛");
        if (together && input.capacity() % 8 != 0)
            throw badRequest("同队选手同桌时，参赛人数须为 8 的倍数");

        var event = new Event();
        event.setOrganizerId(actor);
        event.setTitle(input.title().strip());
        event.setCapacity(input.capacity());
        event.setSignupClosesAt(utc(closes));
        event.setStartsAt(utc(starts));
        event.setSignupOpensAt(utc(opens));
        event.setTeamMode(template.teamMode());
        event.setTeamSize(size);
        event.setTeammatesTogether(template.teammatesTogether());
        event.setAdvanceByTeamScore(teamScoring);
        event.setInstantEvent(instant);
        events.insert(event);
        if (seatingConfigured) seating.configure(event.getId(), input.seatingMode(), input.firstRoundTeamLimit());

        var version = new EventRuleVersion();
        version.setEventId(event.getId());
        version.setTemplateId(input.templateId());
        version.setPublishedBy(actor);
        version.setInstructions(input.instructions().strip());
        ruleVersions.insertFromTemplate(version);
        events.activateRuleVersion(event.getId(), version.getId());

        recordInitialPrize(event.getId(), creator, input);
        if (input.roundStartsAt() != null && !input.roundStartsAt().isEmpty())
            roundSchedule.replace(event.getId(), actor, input.roundStartsAt());
        audit(event.getId(), actor, "event.published", event.getId());
        return detail(event.getId(), authorization);
    }

    /**
     * 登记初始奖金及其来源。
     *
     * <p>主办方承诺和标注赞助商都直接记为已确认，区别只在是否写赞助商名称；
     * 公共奖金池涉及社群资金，交给 {@link CommunityPrizePoolService} 按操作者权限
     * 直接划拨或记为待运营确认的申请。金额为零时不记任何来源。
     */
    private void recordInitialPrize(long eventId, Player creator, EventCreate input) {
        long amount = input.initialFen() == null ? 0 : input.initialFen();
        if (amount <= 0) return;
        String source = input.initialPrizeSource() == null ? "organizer" : input.initialPrizeSource();
        switch (source) {
            case "organizer" -> sponsorships.insertInitial(eventId, creator.id(), amount, null);
            case "sponsor" -> {
                String label = input.initialSponsor() == null ? "" : input.initialSponsor().strip();
                if (label.isEmpty()) throw badRequest("选择标注赞助商时须填写赞助商名称");
                sponsorships.insertInitial(eventId, creator.id(), amount, label);
            }
            case "pool" -> communityPoolService.fundInitial(eventId, amount, creator);
            default -> throw badRequest("初始奖金来源无效");
        }
    }

    @Transactional
    public void editOwnEvent(long id, EventEditRequest input, String authorization) {
        edit(id, input, accounts.requirePlayer(authorization).id(), false);
    }

    /** 由运营后台在已有事务里调用时传 administrator = true，跳过主办方身份和改期时限检查。 */
    public void edit(long id, EventEditRequest input, long actor, boolean administrator) {
        LockedEvent locked = lock(id);
        if (!administrator) requireOrganizer(locked, actor);
        EventView event = requireSummary(id);
        if (!editableEventStatus(event.status()) || !administrator && !beforeOrganizerEditDeadline(event))
            throw conflict("仅可修改尚未开赛的赛事");
        if (input.expectedVersion() != null && !input.expectedVersion().equals(editVersion(event)))
            throw conflict("赛事已被更新，请刷新详情后再修改");

        boolean changeCutoff = input.signupClosesAt() != null && !input.signupClosesAt().equals(event.signupClosesAt());
        boolean changeStart = input.startsAt() != null && !input.startsAt().equals(event.startsAt());
        boolean canRescheduleSignup = RESCHEDULABLE_SIGNUP.contains(event.status());
        if ((changeCutoff && !canRescheduleSignup) || (event.instantEvent() && (changeCutoff || changeStart)))
            throw conflict("当前赛事状态不支持修改所选时间");
        Instant cutoff = changeCutoff ? input.signupClosesAt() : event.signupClosesAt();
        Instant start = changeStart ? input.startsAt() : event.startsAt();
        Instant now = Instant.now();
        if ((changeCutoff && (!cutoff.isAfter(now)
                || (event.signupOpensAt() != null && !cutoff.isAfter(event.signupOpensAt()))))
            || (changeStart && !start.isAfter(now)) || !start.isAfter(cutoff))
            throw badRequest("新截止时间须晚于当前时间和报名开始，开赛须晚于截止");

        if (changeStart) EventRoundScheduleService.validateAfterFirst(roundSchedule.times(id), start);
        String title = input.title().strip();
        String instructions = input.instructions().strip();
        if (!changeCutoff && !changeStart && title.equals(event.title()) && instructions.equals(event.instructions())) return;
        String status = changeCutoff && canRescheduleSignup ? "registration_open" : event.status();
        events.updateDetails(id, title, utc(cutoff), utc(start), status);
        ruleVersions.updateActiveInstructions(id, instructions);
        audits.insertEventDetailsUpdated(actor, id, Long.toString(id), input.reason().strip(),
            event.status(), event.title(), event.instructions(),
            event.signupClosesAt().toString(), event.startsAt().toString(),
            status, title, instructions, cutoff.toString(), start.toString());
        socket.changedAfterCommit("events", id);
    }

    @Transactional
    public void confirmReduction(long id, String snapshot, String authorization) {
        long actor = accounts.requirePlayer(authorization).id();
        LockedEvent event = lock(id);
        requireOrganizer(event, actor);
        if (!"draw_blocked".equals(event.status()) || !events.isReserveSignupOpen(id))
            throw conflict("仅报名截止后、开赛前等待分桌的赛事可确认缩桌");
        draws.confirmReduction(id, requireSummary(id), actor, snapshot);
    }

    /** 仅修改截止时间。小程序无需回传经过展示过滤的标题和说明。 */
    @Transactional
    public void extendSignup(long id, Instant cutoff, String expectedVersion, String authorization) {
        long actor = accounts.requirePlayer(authorization).id();
        var state = lock(id);
        requireOrganizer(state, actor);
        if (!"draw_blocked".equals(state.status()) || !events.isReserveSignupOpen(id))
            throw conflict("当前赛事状态无法延长报名");
        var event = requireSummary(id);
        edit(id, new EventEditRequest(event.title(), event.instructions(), cutoff, null,
            "未满员，主办方延长报名", expectedVersion), actor, false);
    }

    // ---------- 替补邀请 ----------

    private LockedEvent requireReserveManager(long id, long actor, boolean forUpdate) {
        LockedEvent event = readEvent(id, forUpdate);
        requireOrganizer(event, actor);
        if (!events.isReserveSignupOpen(id) && !events.isReserveWindowOpen(id))
            throw conflict("仅报名截止后或比赛进行中可添加替补，按团队总分晋级后须整队递补");
        return event;
    }

    public List<EventReserveCandidate> reserveCandidates(long id, String query, String authorization) {
        long actor = accounts.requirePlayer(authorization).id();
        var event = requireReserveManager(id, actor, false);
        String keyword = query.strip();
        if (keyword.isBlank() || keyword.length() > 100) throw badRequest("请输入昵称或战网 ID，最多 100 个字符");
        return reserveInvitations.candidates(id, event.organizer(), actor, keyword);
    }

    /** 同一赛事的添加、报名和补位共用行锁。直接加入候补，不更改桌位，也不视为选手本人接受。 */
    @Transactional
    public void addReserve(long id, EventReserveAdd input, String authorization) {
        long actor = accounts.requirePlayer(authorization).id();
        var event = requireReserveManager(id, actor, true);
        long target = input.playerId();
        if (actor == target || event.organizer() == target) throw conflict("不能添加自己或本场主办方");
        if (!input.gameId().equals(reserveInvitations.activeGameIdForUpdate(target)))
            throw conflict("账号状态或战网 ID 已变化，请重新搜索");
        requireNewReserve(id, target);
        registrations.upsertWaitlisted(id, target);
        reserveInvitations.markAdded(id, target, actor);
        audit(id, actor, "event.reserve_added", target);
    }

    // 兼容已发布的旧版客户端，旧邀请仍需本人明确接受。
    @Transactional
    public void inviteReserveOwn(long id, EventReserveInviteRequest input, String authorization) {
        inviteReserve(id, input, accounts.requirePlayer(authorization).id(), false);
    }

    public void inviteReserve(long id, EventReserveInviteRequest input, long actor, boolean administrator) {
        LockedEvent locked = lock(id);
        if (!administrator) requireOrganizer(locked, actor);
        requireReserveWindow(id);
        Long target = users.selectIdByGameId(input.gameId().strip());
        if (target == null) throw notFound("未找到可参赛的战网 ID");
        if (actor == target || locked.organizer() == target)
            throw badRequest("不能邀请自己或赛事主办方");
        requireNewReserve(id, target);
        if (reserveInvitations.existsPending(id, target)) return;
        reserveInvitations.upsert(id, target, actor);
        audit(id, actor, "event.reserve_invited", id);
    }

    public List<EventReserveInvitation> reserveInvitations(String authorization) {
        long actor = accounts.requirePlayer(authorization).id();
        return reserveInvitations.selectMine(actor).stream()
            .map(row -> new EventReserveInvitation(row.eventId(), row.title(), row.inviter(), row.status(), row.available()))
            .toList();
    }

    @Transactional
    public void replyReserve(long id, EventInviteReply reply, String authorization) {
        long actor = accounts.requireGameId(authorization).id();
        lock(id);
        String state = reserveInvitations.selectStatus(id, actor);
        if (state == null) throw notFound("没有该赛事的替补邀请");
        String result = reply.accept() ? "accepted" : "declined";
        if (state.equals(result)) return;
        if (!state.equals("pending")) throw conflict("邀请已处理");
        if (reply.accept()) {
            requireReserveWindow(id);
            requireNewReserve(id, actor);
            registrations.upsertWaitlisted(id, actor);
        }
        reserveInvitations.updateStatus(id, actor, result);
        audit(id, actor, reply.accept() ? "event.reserve_accepted" : "event.reserve_declined", id);
    }

    private void requireNewReserve(long event, long player) {
        String current = registration(event, player);
        if (current != null && !current.equals("withdrawn"))
            throw conflict("该玩家已参赛、在候补名单中或已被移除");
    }

    private void requireReserveWindow(long id) {
        if (!events.isReserveWindowOpen(id))
            throw conflict("仅可在赛事进行中邀请候补。按团队总分晋级的赛事后续轮次需要整队递补");
    }

    // ---------- 报名与弃权 ----------

    /** 独立入口，避免跨过截止时间的旧报名请求被静默改成替补，延期也不会误转为正式报名。 */
    @Transactional
    public EventRegistrationResult joinReserve(long id, String authorization) {
        long actor = accounts.requireGameId(authorization).id();
        lock(id);
        if (!events.isReserveSignupOpen(id)) throw conflict("仅正式报名截止后至开赛前可报名替补");
        String current = registration(id, actor);
        if ("waitlisted".equals(current)) return new EventRegistrationResult(current);
        if (current != null && !"withdrawn".equals(current))
            throw conflict("已正式报名或已被移除，无法报名替补");
        registrations.upsertWaitlisted(id, actor);
        audit(id, actor, "event.registration_waitlisted", actor);
        return new EventRegistrationResult("waitlisted");
    }

    @Transactional
    public EventRegistrationResult join(long id, EventJoin input, String authorization) {
        long actor = accounts.requireGameId(authorization).id();
        LockedEvent event = lock(id);
        if (!event.registrationOpen()) throw conflict(event.registrationPending() ? "报名尚未开始" : "报名已截止");
        String existing = registration(id, actor);
        if ("confirmed".equals(existing) || "waitlisted".equals(existing)) return new EventRegistrationResult(existing);
        if ("removed".equals(existing)) throw conflict("报名已被移除");
        int confirmed = registrations.countConfirmed(id);
        String status = confirmed < event.capacity() ? "confirmed" : "waitlisted";
        Long team = null;
        if (event.teamMode().equals("free") && "confirmed".equals(status)) {
            team = teams.choose(id, event.capacity(), event.teamSize(), input);
        } else if (input != null && (input.teamId() != null || input.teamName() != null)) {
            // 最后一个名额被抢先占用时，不把选队请求静默改成候补。
            throw conflict(event.teamMode().equals("free") ? "正式名额已满，请刷新后加入候补" : "该场赛事不能手动选队");
        }
        registrations.upsert(id, actor, status, team);
        if (event.instantEvent() && confirmed + 1 == event.capacity()) events.closeSignupWhenFull(id);
        audit(id, actor, "event.registration_" + status, actor);
        return new EventRegistrationResult(status);
    }

    @Transactional
    public void withdraw(long id, String authorization, String snapshot) {
        long actor = accounts.requirePlayer(authorization).id();
        LockedEvent event = lock(id);
        if (!WITHDRAWABLE_STATUS.contains(event.status())) throw conflict("当前赛事状态不可弃权");
        String previous = registration(id, actor);
        if (!"confirmed".equals(previous) && !"waitlisted".equals(previous)) return;
        if (snapshot == null || snapshot.isBlank()) throw conflict("请更新小程序或刷新网页后再操作");
        var policy = withdrawal(id, requireSummary(id), actor, previous);
        if (policy == null || !withdrawalVersion(id, actor, policy).equals(snapshot))
            throw conflict("报名状态或赛程已变化，未执行退出，请重新核对");
        if (!policy.allowed()) throw conflict(policy.message());
        if ("confirmed".equals(previous) && List.of("drawn", "running").contains(event.status())) {
            // 已分桌的确认选手走座位弃权，座位和成绩由成绩模块处理。
            scores.withdrawFromDraw(id, actor);
            return;
        }
        boolean promote = "confirmed".equals(previous) && event.registrationOpen();
        Long teamId = promote && event.teamMode().equals("free") ? registrations.selectTeamId(id, actor) : null;
        registrations.withdraw(id, actor);
        if (promote) registrations.promoteNextWaitlisted(id, teamId);
        if (event.teamMode().equals("free")) teams.removeEmpty(id);
        audit(id, actor, "event.registration_withdrawn", actor);
    }

    // ---------- 赞助与奖池 ----------

    public List<EventSponsor> sponsors(long id, String authorization) {
        Long actor = authorization == null ? null : accounts.requirePlayer(authorization).id();
        LockedEvent event = readEvent(id, false);
        boolean organizer = accounts.canManageEvent(actor, event.organizer());
        boolean cancelled = event.status().equals("cancelled");
        return sponsorships.selectRows(id, organizer, actor == null ? 0 : actor).stream()
            .map(row -> new EventSponsor(row.id(), row.name(), row.amountFen(), row.status(), row.kind(),
                organizer && !event.prizeClosed() && !cancelled && row.status().equals("pending"),
                organizer && cancelled && row.kind().equals("additional") && row.status().equals("confirmed")))
            .toList();
    }

    @Transactional
    public void sponsor(long id, EventSponsorRequest input, String authorization) {
        long actor = accounts.requirePlayer(authorization).id();
        LockedEvent event = lock(id);
        Long saved = sponsorships.selectSavedAmount(id, actor, input.requestKey());
        if (saved != null) {
            // 同一幂等键重复提交：金额一致就当成功，不一致说明调用方换了金额。
            if (!saved.equals(input.amountFen())) throw conflict("该登记请求已使用");
            return;
        }
        if (event.prizeClosed() || !SPONSORABLE_STATUS.contains(event.status()))
            throw conflict("当前状态暂停赞助登记");
        if (input.requestKey().equals("initial")) throw conflict("该登记请求已使用");

        var sponsorship = new EventSponsorship();
        sponsorship.setEventId(id);
        sponsorship.setKind("additional");
        sponsorship.setSubmittedBy(actor);
        sponsorship.setAmountFen(input.amountFen());
        sponsorship.setPublicAnonymous(Boolean.TRUE.equals(input.anonymous()));
        sponsorship.setNote(input.note());
        sponsorship.setRequestKey(input.requestKey());
        sponsorships.insert(sponsorship);
        audit(id, actor, "event.sponsor_registered", sponsorship.getId());
    }

    @Transactional
    public void confirmSponsor(long id, long sponsorId, String authorization) {
        long actor = accounts.requirePlayer(authorization).id();
        LockedEvent event = lock(id);
        requireOrganizer(event, actor);
        String status = sponsorships.selectStatus(sponsorId, id);
        if (status == null) throw notFound("赞助记录不存在");
        if ("confirmed".equals(status)) return;
        if (!"pending".equals(status) || event.prizeClosed() || event.status().equals("cancelled"))
            throw conflict("该赞助无法确认，奖池可能已锁定");
        sponsorships.confirm(sponsorId, id, actor);
        audit(id, actor, "event.sponsor_confirmed", sponsorId);
    }

    @Transactional
    public void refund(long id, long sponsorId, EventRefundRequest input, String authorization) {
        long actor = accounts.requirePlayer(authorization).id();
        LockedEvent event = lock(id);
        requireOrganizer(event, actor);
        if (!event.status().equals("cancelled")) throw conflict("仅取消赛事可登记退款");
        String status = sponsorships.selectAdditionalStatus(sponsorId, id);
        if (status == null) throw notFound("追加赞助记录不存在");
        if (status.equals("refunded")) return;
        if (!status.equals("confirmed")) throw conflict("仅已确认到账的追加赞助可登记退款");
        sponsorships.refund(sponsorId, id, actor);
        audits.insertEventSponsorRefunded(actor, id, Long.toString(sponsorId), input.note());
    }

    // ---------- 取消 ----------

    @Transactional
    public void cancel(long id, EventCancelRequest input, String authorization) {
        long actor = accounts.requirePlayer(authorization).id();
        LockedEvent event = lock(id);
        requireOrganizer(event, actor);
        cancelLocked(id, actor, event, input.reason());
    }

    /** 由运营后台在已有事务里调用。 */
    public void cancelForModeration(long id, long actor, String reason) {
        cancelLocked(id, actor, lock(id), reason);
    }

    private void cancelLocked(long id, long actor, LockedEvent event, String reason) {
        if (event.status().equals("cancelled")) return;
        if (!CANCELLABLE_STATUS.contains(event.status()))
            throw conflict("已有正式成绩的赛事无法直接取消");
        int closed = sponsorships.rejectPendingAdditional(id);
        communityPool.rejectPendingRequests(id, actor);
        communityPool.lockPool();
        communityPool.returnForCancellation(id, actor, reason.strip());
        events.updateStatus(id, "cancelled");
        audits.insertEventCancelled(actor, id, Long.toString(id), reason.strip(), closed);
        socket.changedAfterCommit("events", id);
    }

    // ---------- 内部 ----------

    private EventView requireSummary(long id) {
        EventRow row = events.selectSummary(id);
        if (row == null) throw notFound("赛事不存在");
        return toView(row);
    }

    private LockedEvent lock(long id) {
        return readEvent(id, true);
    }

    private LockedEvent readEvent(long id, boolean lock) {
        LockedEvent event = events.selectLocked(id, lock);
        if (event == null) throw notFound("赛事不存在");
        return event;
    }

    private void requireOrganizer(LockedEvent event, long actor) {
        if (!accounts.canManageEvent(actor, event.organizer()))
            throw Problems.of(HttpStatus.FORBIDDEN, "仅主办方或协办管理员可执行");
    }

    private String registration(long event, long actor) {
        return registrations.selectStatus(event, actor);
    }

    private void audit(long event, long actor, String action, long target) {
        audits.insertEventAction(actor, event, action, Long.toString(target));
        socket.changedAfterCommit("events", event);
    }

    /** 详情页的乐观锁版本：状态、时间和两段文本的摘要，改了任何一项都会变。 */
    private static String editVersion(EventView event) {
        String title = event.title();
        String instructions = event.instructions();
        String snapshot = String.join("|", event.id(), event.status(), event.organizerId(),
            event.signupClosesAt().toString(), event.startsAt().toString(),
            title.length() + ":" + title, instructions.length() + ":" + instructions);
        return UUID.nameUUIDFromBytes(snapshot.getBytes(StandardCharsets.UTF_8)).toString();
    }

    private static boolean editableEventStatus(String status) {
        return EDITABLE_STATUS.contains(status);
    }

    private static boolean beforeOrganizerEditDeadline(EventView event) {
        return editableEventStatus(event.status()) && event.startsAt().isAfter(Instant.now());
    }

    private static EventView toView(EventRow row) {
        return new EventView(row.id(), row.organizerId(), row.organizer(), row.title(),
            row.capacity(), row.confirmed(), row.waiting(),
            utc(row.signupClosesAt()), utc(row.startsAt()), row.status(), row.template(), row.instructions(),
            row.poolFen(), utc(row.signupOpensAt()), row.teamMode(), row.teamSize(), row.teammatesTogether(),
            row.advanceByTeamScore(), row.instantEvent(), row.champion(), championTeam(row));
    }

    private static EventChampionTeam championTeam(EventRow row) {
        if (row.championTeamName() == null) return null;
        String members = row.championTeamMembers();
        return new EventChampionTeam(row.championTeamName(),
            members == null ? List.of() : JSON.readValue(members, MEMBER_LIST).stream().sorted().toList());
    }

    private static LocalDateTime utc(Instant value) {
        return value == null ? null : LocalDateTime.ofInstant(value, ZoneOffset.UTC);
    }

    private static Instant utc(LocalDateTime value) {
        return value == null ? null : value.toInstant(ZoneOffset.UTC);
    }

    private static ResponseStatusException badRequest(String reason) {
        return Problems.of(HttpStatus.BAD_REQUEST, reason);
    }

    private static ResponseStatusException conflict(String reason) {
        return Problems.of(HttpStatus.CONFLICT, reason);
    }

    private static ResponseStatusException notFound(String reason) {
        return Problems.of(HttpStatus.NOT_FOUND, reason);
    }
}
