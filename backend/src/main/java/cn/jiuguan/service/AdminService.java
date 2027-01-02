package cn.jiuguan.service;

import cn.jiuguan.common.Player;
import cn.jiuguan.common.Problems;
import cn.jiuguan.dto.AdminAuditEntry;
import cn.jiuguan.dto.AdminAuditPage;
import cn.jiuguan.dto.AdminCarRecord;
import cn.jiuguan.dto.AdminDirectory;
import cn.jiuguan.dto.AdminDirectoryEntry;
import cn.jiuguan.dto.AdminEventRecord;
import cn.jiuguan.dto.AdminOverview;
import cn.jiuguan.dto.AdminPermissions;
import cn.jiuguan.dto.AdminPlayerRecord;
import cn.jiuguan.dto.AdminReason;
import cn.jiuguan.dto.AdminResetPassword;
import cn.jiuguan.dto.AdminStatusChange;
import cn.jiuguan.dto.EventEditRequest;
import cn.jiuguan.dto.EventReserveInviteRequest;
import cn.jiuguan.dto.EventReserveCandidate;
import cn.jiuguan.dto.EventReserveAdd;
import cn.jiuguan.dto.EventScoreReport;
import cn.jiuguan.dto.EventSeatReplacement;
import cn.jiuguan.entity.AppUser;
import cn.jiuguan.mapper.AdminMapper;
import cn.jiuguan.mapper.AppUserMapper;
import cn.jiuguan.mapper.AuditEventMapper;
import cn.jiuguan.mapper.UserSessionMapper;
import cn.jiuguan.mapper.model.AdminPlayerRow;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 运营后台：首页计数、管理目录、审计流水，以及对玩家账号和车队/赛事的管理动作。
 *
 * <p>所有方法都先 {@code requireAdministrator}。管理端的路径隔离在
 * {@code WebSurface} 的拦截器里做，玩家端访问这些接口会直接拿到 404。
 */
@Service
public class AdminService {
    private static final int PAGE_SIZE = 20;

    /** 审计列表允许筛选的动作白名单，避免把内部动作暴露成筛选项。 */
    private static final List<String> AUDIT_ACTIONS = List.of(
        "player.permissions_updated", "player.status_updated", "car.moderation_cancelled",
        "car.idle_disbanded", "event.absent_removed", "event.absent_replaced", "event.game_confirmed",
        "event.cancelled", "event.organizer_changed", "event.details_updated", "event.reserve_invited",
        "event.reserve_accepted", "event.reserve_declined", "moderation.case_updated",
        "event.community_pool_requested", "event.community_pool_request_confirmed",
        "event.community_pool_request_rejected", "event.community_pool_allocated",
        "admin.password_reset", "admin.password_changed", "ai.settings");

    private static final List<String> AUDIT_KINDS = List.of("", "player", "car", "event", "moderation_case", "ai");
    private static final List<String> LOGIN_FILTERS = List.of("", "web", "wechat", "wechat_only");

    /** 每种目录资源允许的状态筛选值。 */
    private static final Map<String, List<String>> DIRECTORY_STATUS = Map.of(
        "players", List.of("active", "restricted", "closed"),
        "cars", List.of("recruiting", "locked", "disbanded", "cancelled"),
        "events", List.of("draft", "registration_open", "draw_pending", "draw_blocked", "drawn", "running",
            "results_public", "completed", "cancelled"));

    private final AdminMapper admin;
    private final AppUserMapper users;
    private final UserSessionMapper sessions;
    private final AuditEventMapper audits;
    private final AccountService accounts;
    private final CarService cars;
    private final EventService events;
    private final EventScoreService scores;

    public AdminService(AdminMapper admin, AppUserMapper users, UserSessionMapper sessions,
                        AuditEventMapper audits, AccountService accounts,
                        CarService cars, EventService events, EventScoreService scores) {
        this.admin = admin;
        this.users = users;
        this.sessions = sessions;
        this.audits = audits;
        this.accounts = accounts;
        this.cars = cars;
        this.events = events;
        this.scores = scores;
    }

    public AdminOverview overview(String authorization) {
        accounts.requireAdministrator(authorization);
        var row = admin.selectOverview();
        return new AdminOverview(row.players(), row.activeCars(), row.activeEvents(), row.openCases(), row.blockedEvents());
    }

    public AdminCarRecord car(long id, String authorization) {
        accounts.requireAdministrator(authorization);
        return new AdminCarRecord(cars.detail(id, null), cars.history(id));
    }

    public AdminEventRecord event(long id, String authorization) {
        accounts.requireAdministrator(authorization);
        var board = scores.view(id, authorization);
        return new AdminEventRecord(events.detail(id, authorization), board.results(), board);
    }

    public void confirmReduction(long id, String snapshot, String authorization) {
        accounts.requireAdministrator(authorization);
        events.confirmReduction(id, snapshot, authorization);
    }

    // ---- 赛事成绩：运营代报、代确认、代补位 ----

    public void reportEventRank(long id, long desk, int number, long seat,
                                EventScoreReport input, String authorization) {
        accounts.requireAdministrator(authorization);
        scores.report(id, desk, number, seat, input, authorization);
    }

    public void clearEventRank(long id, long desk, int number, long seat, int rank, Long version, String authorization) {
        accounts.requireAdministrator(authorization);
        scores.clearRank(id, desk, number, seat, rank, version, authorization);
    }

    public void confirmEventGame(long id, long desk, int number, String authorization, String snapshot) {
        accounts.requireAdministrator(authorization);
        scores.confirm(id, desk, number, authorization, snapshot);
    }

    public EventSeatReplacement replaceEventSeat(long id, long desk, long seat, String authorization) {
        accounts.requireAdministrator(authorization);
        return scores.replaceAbsent(id, desk, seat, authorization);
    }

    // ---- 车队与赛事的管理动作 ----

    @Transactional
    public void cancelCar(long id, AdminReason input, String authorization) {
        cars.cancelForModeration(id, accounts.requireAdministrator(authorization).id(), input.reason().strip());
    }

    @Transactional
    public void cancelEvent(long id, AdminReason input, String authorization) {
        events.cancelForModeration(id, accounts.requireAdministrator(authorization).id(), input.reason().strip());
    }

    @Transactional
    public void editEvent(long id, EventEditRequest input, String authorization) {
        events.edit(id, input, accounts.requireAdministrator(authorization).id(), true);
    }

    public List<EventReserveCandidate> reserveCandidates(long id, String query, String authorization) {
        accounts.requireAdministrator(authorization);
        return events.reserveCandidates(id, query, authorization);
    }

    public void addReserve(long id, EventReserveAdd input, String authorization) {
        accounts.requireAdministrator(authorization);
        events.addReserve(id, input, authorization);
    }

    @Transactional
    public void inviteReserve(long id, EventReserveInviteRequest input, String authorization) {
        events.inviteReserve(id, input, accounts.requireAdministrator(authorization).id(), true);
    }

    // ---- 玩家账号 ----

    public AdminPlayerRecord player(long id, String authorization) {
        accounts.requireAdministrator(authorization);
        return playerRecord(id, false);
    }

    @Transactional
    public void setPlayerStatus(long id, AdminStatusChange change, String authorization) {
        long actor = accounts.requireAdministrator(authorization).id();
        var player = playerRecord(id, true);
        if (player.administrator() || "closed".equals(player.status()))
            throw Problems.of(HttpStatus.CONFLICT, "管理员或已关闭账号不能通过此操作变更状态");
        if (player.status().equals(change.status())) return;
        users.update(null, new LambdaUpdateWrapper<AppUser>()
            .eq(AppUser::getId, id)
            .set(AppUser::getStatus, change.status()));
        if ("restricted".equals(change.status())) sessions.deleteByUser(id);
        audits.insertPlayerStatusUpdated(actor, Long.toString(id), change.reason().strip(),
            player.status(), change.status());
    }

    @Transactional
    public void setPermissions(long id, AdminPermissions input, String authorization) {
        long actor = accounts.requireAdministrator(authorization).id();
        // 操作者与目标一起按 ID 升序加锁，避免两个管理员互相改对方时死锁。
        users.selectIdsForUpdate(List.of(actor, id));
        var operator = playerRecord(actor, true);
        if (!operator.administrator() || !"active".equals(operator.status()))
            throw Problems.of(HttpStatus.FORBIDDEN, "仅平台管理员可操作");
        var target = playerRecord(id, true);
        if (!"active".equals(target.status()))
            throw Problems.of(HttpStatus.CONFLICT, "仅可设置正常账号的权限");
        if (id == actor && !input.administrator())
            throw Problems.of(HttpStatus.CONFLICT, "不能撤销自己的管理员权限");
        if (input.administrator() && !target.administrator()
                && (!target.webPassword() || target.username() == null && target.gameId() == null))
            throw Problems.of(HttpStatus.CONFLICT, "授予管理员权限前，账号须具备网页登录方式");
        if (target.administrator() == input.administrator()) return;
        users.update(null, new LambdaUpdateWrapper<AppUser>()
            .eq(AppUser::getId, id)
            .set(AppUser::getIsPlatformAdmin, input.administrator()));
        if (!input.administrator()) sessions.deleteByUserAndSurface(id, "admin");
        audits.insertPlayerPermissionsUpdated(actor, Long.toString(id), input.reason().strip(),
            target.administrator(), input.administrator());
    }

    @Transactional
    public void resetPassword(long id, AdminResetPassword input, String authorization) {
        long actor = accounts.requireAdministrator(authorization).id();
        var target = playerRecord(id, true);
        if (target.administrator() || "closed".equals(target.status()))
            throw Problems.of(HttpStatus.CONFLICT, "仅可重置未关闭的普通玩家账号");
        accounts.replacePassword(id, input.newPassword());
        audits.insertAdminPasswordReset(actor, Long.toString(id), input.reason().strip());
    }

    private AdminPlayerRecord playerRecord(long id, boolean lock) {
        AdminPlayerRow row = users.selectAdminRecord(id, lock);
        if (row == null) throw Problems.of(HttpStatus.NOT_FOUND, "玩家不存在");
        return new AdminPlayerRecord(Long.toString(row.id()), row.displayName(), row.gameId(), row.status(),
            row.administrator(), row.username(), row.webPassword(), row.wechatBound(), utc(row.createdAt()));
    }

    // ---- 审计与目录 ----

    public AdminAuditPage audit(String kind, String action, String q, String target, int page, int limit,
                                String authorization) {
        accounts.requireAdministrator(authorization);
        if (page < 1 || limit < 1 || limit > PAGE_SIZE || !AUDIT_KINDS.contains(kind)
                || (!action.isEmpty() && !AUDIT_ACTIONS.contains(action)) || q.length() > 160
                || (!target.isEmpty() && (!target.matches("[1-9][0-9]{0,18}") || kind.isEmpty())))
            throw Problems.of(HttpStatus.BAD_REQUEST, "筛选条件无效");
        var rows = admin.selectAuditPage(AUDIT_ACTIONS, kind, action, target, q.strip(),
            limit + 1, (page - 1L) * limit);
        var entries = rows.stream().limit(limit)
            .map(row -> new AdminAuditEntry(row.action(), row.targetType(), row.targetId(), row.targetName(),
                row.actor(), row.reason(), row.beforeStatus(), row.afterStatus(), utc(row.occurredAt()),
                row.beforeAdministrator(), row.afterAdministrator(), row.tableNumber(), row.gameNumber(),
                row.withdrawnPlayer(), row.replacementPlayer(), row.seatNumber(), row.stageNumber()))
            .toList();
        return new AdminAuditPage(entries, rows.size() > limit);
    }

    public AdminDirectory directory(String resource, String q, int page, String status, String login,
                                    String authorization) {
        accounts.requireAdministrator(authorization);
        if (page < 1 || q.length() > 160 || !LOGIN_FILTERS.contains(login)
                || (!login.isEmpty() && !resource.equals("players")))
            throw Problems.of(HttpStatus.BAD_REQUEST, "查询参数无效");
        var statuses = DIRECTORY_STATUS.get(resource);
        if (statuses == null) throw Problems.of(HttpStatus.NOT_FOUND, "管理目录不存在");
        if (!status.isEmpty() && !statuses.contains(status))
            throw Problems.of(HttpStatus.BAD_REQUEST, "状态筛选无效");
        var rows = admin.selectDirectory(resource, status, q.strip(), login, PAGE_SIZE + 1, (page - 1L) * PAGE_SIZE);
        var entries = rows.stream().limit(PAGE_SIZE)
            .map(row -> new AdminDirectoryEntry(row.id(), row.name(), row.relatedName(), row.status(),
                utc(row.createdAt()), row.username(), row.webPassword(), row.wechatBound()))
            .toList();
        return new AdminDirectory(entries, rows.size() > PAGE_SIZE);
    }

    /** 库里的 datetime 是 UTC，连接初始化时已把会话时区设成 +00:00。 */
    private static Instant utc(LocalDateTime time) {
        return time == null ? null : time.toInstant(ZoneOffset.UTC);
    }
}
