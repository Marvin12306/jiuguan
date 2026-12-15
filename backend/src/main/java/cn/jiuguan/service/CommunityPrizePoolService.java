package cn.jiuguan.service;

import cn.jiuguan.common.Player;
import cn.jiuguan.common.Problems;
import cn.jiuguan.dto.EventSponsorRequest;
import cn.jiuguan.mapper.AuditEventMapper;
import cn.jiuguan.mapper.CommunityPrizePoolMapper;
import cn.jiuguan.mapper.CommunityPrizePoolMapper.*;
import cn.jiuguan.mapper.EventMapper;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Objects;
import java.util.Set;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class CommunityPrizePoolService {
    private static final List<String> ALLOCATABLE = List.of("registration_open", "draw_pending", "draw_blocked", "drawn");
    private static final Set<String> LEDGER_KINDS = Set.of("", "registered", "confirmed", "allocated", "supported", "returned", "available");
    private final CommunityPrizePoolMapper pool;
    private final AccountService accounts;
    private final EventMapper events;
    private final AuditEventMapper audits;

    public record AllocationRequest(@NotNull @Min(1) Long eventId, @NotNull @Min(1) @Max(100000000) Long amountFen,
                                    @NotBlank @Size(max = 100) String requestKey) {}
    public record Pending(long amountFen, long count) {}
    public record Statistics(long confirmedCount, long allocatedFen, long supportedEvents, long returnedFen,
                             Pending pending) {}
    /** 后台展示的划拨申请，时间带时区，前端可直接格式化。 */
    public record RequestView(String id, String eventId, String eventTitle, long amountFen, String requester,
                              String status, Instant createdAt) {}
    public record Overview(long confirmedFen, long availableFen, Statistics statistics, List<Entry> entries,
                           List<Donation> donations, List<EventChoice> events, List<SponsorRank> leaderboard,
                           List<RequestView> requests) {}

    public CommunityPrizePoolService(CommunityPrizePoolMapper pool, AccountService accounts, EventMapper events,
                                     AuditEventMapper audits) {
        this.pool = pool;
        this.accounts = accounts;
        this.events = events;
        this.audits = audits;
    }

    @Transactional(readOnly = true)
    public Overview overview(String auth, boolean admin, int page, String kind) {
        long viewer = admin ? accounts.requireAdministrator(auth).id()
            : auth == null ? 0 : accounts.requirePlayer(auth).id();
        if (page < 1 || page > 100000) throw Problems.of(HttpStatus.BAD_REQUEST, "页码无效");
        if (!LEDGER_KINDS.contains(kind)) throw Problems.of(HttpStatus.BAD_REQUEST, "流水类型无效");
        int offset = (page - 1) * 50;
        var totals = pool.summary();
        var statistics = new Statistics(totals.confirmedCount(), totals.allocatedFen(), totals.supportedEvents(),
            totals.returnedFen(), admin ? new Pending(totals.pendingFen(), totals.pendingCount()) : null);
        return new Overview(totals.confirmedFen(), totals.confirmedFen() - totals.allocatedFen(),
            statistics, pool.ledger(admin, viewer, kind, offset), admin ? pool.actionableDonations(offset) : List.of(),
            viewer == 0 ? List.of() : pool.eligibleEvents(admin ? ALLOCATABLE : EventService.SPONSORABLE_STATUS),
            admin ? List.of() : pool.leaderboard(), admin ? pendingRequests(offset) : List.of());
    }

    private List<RequestView> pendingRequests(int offset) {
        return pool.pendingRequests(offset).stream()
            .map(request -> new RequestView(request.id(), request.eventId(), request.eventTitle(),
                request.amountFen(), request.requester(), request.status(), utc(request.createdAt())))
            .toList();
    }

    @Transactional
    public void register(EventSponsorRequest input, String auth) {
        long actor = accounts.requirePlayer(auth).id();
        boolean anonymous = Boolean.TRUE.equals(input.anonymous());
        pool.register(actor, input.amountFen(), anonymous, input.note(), input.requestKey());
        var saved = pool.saved(actor, input.requestKey());
        if (saved.amountFen() != input.amountFen() || saved.anonymous() != anonymous
            || !Objects.equals(saved.note(), input.note())) throw conflict("该登记请求已用于另一笔赞助");
    }

    @Transactional
    public void confirm(long id, String auth) {
        long actor = accounts.requireAdministrator(auth).id();
        pool.lockPool();
        if (pool.confirm(id, actor) == 0 && pool.exists(id) == null)
            throw Problems.of(HttpStatus.NOT_FOUND, "赞助记录不存在");
    }

    @Transactional
    public void allocate(long id, AllocationRequest input, String auth) {
        long actor = accounts.requireAdministrator(auth).id();
        // 所有涉及赛事的写入先锁赛事，再锁赞助，和奖励锁定及取消互斥。
        var event = events.selectLocked(input.eventId(), true);
        if (event == null) throw Problems.of(HttpStatus.NOT_FOUND, "赛事不存在");
        pool.lockPool();
        Long confirmedAmount = pool.lockConfirmedAmount(id);
        if (confirmedAmount == null) throw Problems.of(HttpStatus.NOT_FOUND, "赞助记录不存在");
        var saved = pool.savedAllocation(id, input.requestKey());
        if (saved != null) {
            if (saved.eventId() != input.eventId() || saved.amountFen() != input.amountFen())
                throw conflict("该划拨请求已使用");
            return;
        }
        if (event.prizeClosed() || !ALLOCATABLE.contains(event.status())) throw conflict("赛事奖金已锁定或当前不可划拨");
        if (confirmedAmount == 0) throw conflict("请先确认线下到账");
        if (input.amountFen() > confirmedAmount - pool.allocated(id)) throw conflict("该笔赞助的可划拨余额不足");
        pool.allocate(id, input.eventId(), input.amountFen(), actor, input.requestKey());
        audits.insertEventAction(actor, input.eventId(), "event.community_pool_allocated", Long.toString(id));
    }

    /**
     * 创建赛事时把初始奖金登记为公共池来源。
     *
     * <p>运营自己办赛时直接划拨；其他主办方只记一笔申请，运营确认后才动奖金池。
     * 余额不足时整个发布回滚，避免出现「赛事已发布但奖金没到位」。
     */
    @Transactional
    public void fundInitial(long eventId, long amountFen, Player actor) {
        var event = events.selectLocked(eventId, true);
        if (event == null) throw Problems.of(HttpStatus.NOT_FOUND, "赛事不存在");
        if (actor.platformAdmin()) {
            allocateFromPool(eventId, amountFen, actor.id(), "initial-" + eventId);
            audits.insertEventAction(actor.id(), eventId, "event.community_pool_allocated", Long.toString(eventId));
            return;
        }
        pool.insertRequest(eventId, amountFen, actor.id(), "initial");
        audits.insertEventAction(actor.id(), eventId, "event.community_pool_requested", Long.toString(amountFen));
    }

    /** 运营处理主办方的公共池划拨申请。approve 为假时驳回，不动奖金池。 */
    @Transactional
    public void resolveRequest(long id, boolean approve, String auth) {
        long actor = accounts.requireAdministrator(auth).id();
        var request = pool.findRequest(id);
        if (request == null) throw Problems.of(HttpStatus.NOT_FOUND, "划拨申请不存在");
        long eventId = Long.parseLong(request.eventId());
        // 锁顺序固定为赛事 → 申请 → 赞助，和奖励锁定、取消赛事互斥。
        var event = events.selectLocked(eventId, true);
        if (event == null) throw Problems.of(HttpStatus.NOT_FOUND, "赛事不存在");
        String status = pool.lockRequest(id, eventId);
        if (status == null) throw Problems.of(HttpStatus.NOT_FOUND, "划拨申请不存在");
        if (!"pending".equals(status)) throw conflict("该申请已处理");
        if (approve) {
            if (event.prizeClosed() || !ALLOCATABLE.contains(event.status()))
                throw conflict("赛事奖金已锁定或当前不可划拨");
            allocateFromPool(eventId, request.amountFen(), actor, "request-" + id);
        }
        if (pool.resolveRequest(id, approve ? "confirmed" : "rejected", actor) == 0)
            throw conflict("该申请已处理");
        audits.insertEventAction(actor, eventId,
            approve ? "event.community_pool_request_confirmed" : "event.community_pool_request_rejected",
            Long.toString(id));
    }

    /**
     * 按到账先后从各笔赞助里扣，直到凑够金额。
     * 到账、划拨和退回共用公共池行锁，余额在加锁之后读取，不会被两笔划拨重复使用。
     */
    private void allocateFromPool(long eventId, long amountFen, long actor, String requestKey) {
        pool.lockPool();
        long remaining = amountFen;
        for (AvailableDonation donation : pool.availableDonations()) {
            if (remaining == 0) break;
            long part = Math.min(remaining, donation.availableFen());
            if (part <= 0) continue;
            pool.allocate(donation.id(), eventId, part, actor, requestKey);
            remaining -= part;
        }
        if (remaining > 0) throw conflict("公共奖金池可划拨余额不足");
    }

    public Sources eventSources(long id) {
        var sources = pool.eventSources(id);
        if (sources == null) throw Problems.of(HttpStatus.NOT_FOUND, "赛事不存在");
        return sources;
    }

    private static RuntimeException conflict(String message) {
        return Problems.of(HttpStatus.CONFLICT, message);
    }

    /** 库里的 datetime 是 UTC，连接初始化时已把会话时区设成 +00:00。 */
    private static Instant utc(LocalDateTime time) {
        return time == null ? null : time.toInstant(ZoneOffset.UTC);
    }
}
