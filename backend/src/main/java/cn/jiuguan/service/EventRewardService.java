package cn.jiuguan.service;

import cn.jiuguan.common.Problems;
import cn.jiuguan.dto.EventRewardCreate;
import cn.jiuguan.dto.EventRewardItem;
import cn.jiuguan.dto.EventRewardPayout;
import cn.jiuguan.dto.EventRewardPlan;
import cn.jiuguan.dto.EventRewardUpdate;
import cn.jiuguan.entity.EventPrizeItem;
import cn.jiuguan.mapper.AuditEventMapper;
import cn.jiuguan.mapper.EventPrizeItemMapper;
import cn.jiuguan.mapper.EventRewardRecordMapper;
import cn.jiuguan.mapper.model.EventRewardEventRow;
import java.util.List;
import java.util.Objects;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 赛事奖励：方案编辑、锁定、发放登记。
 *
 * <p>方案在开赛前可改，开赛时自动锁定；现金分配总额不能超过已确认奖池。
 * 发放记录在成绩公示后生成，之后只能改状态和备注。
 */
@Service
public class EventRewardService {
    private static final List<String> EDITABLE_STATUS =
        List.of("registration_open", "drawn", "draw_blocked");
    private static final List<String> PAYOUT_EDITABLE_STATUS = List.of("results_public", "completed");

    private final EventPrizeItemMapper items;
    private final EventRewardRecordMapper records;
    private final AuditEventMapper audits;
    private final AccountService accounts;

    public EventRewardService(EventPrizeItemMapper items, EventRewardRecordMapper records,
                              AuditEventMapper audits, AccountService accounts) {
        this.items = items;
        this.records = records;
        this.audits = audits;
        this.accounts = accounts;
    }

    @Transactional(readOnly = true)
    public EventRewardPlan view(long id, String authorization) {
        EventRewardEventRow event = event(id, false);
        boolean organizer = authorization != null
            && accounts.canManageEvent(accounts.requirePlayer(authorization).id(), event.organizer());
        List<EventRewardItem> plan = items.selectByEvent(id);
        List<EventRewardPayout> payouts = records.selectByEvent(id).stream()
            .map(row -> organizer ? row : new EventRewardPayout(row.id(), row.rank(), row.name(), row.kind(),
                row.amountFen(), row.goodsName(), row.quantity(), row.status(), null))
            .toList();
        long allocated = plan.stream().map(EventRewardItem::amountFen)
            .filter(Objects::nonNull).mapToLong(Long::longValue).sum();
        return new EventRewardPlan(locked(event) || !beforeStart(event),
            organizer && editable(event), organizer, organizer && payoutEditable(event), allocated, plan, payouts);
    }

    @Transactional
    public void add(long id, EventRewardCreate body, String authorization) {
        long actor = accounts.requirePlayer(authorization).id();
        EventRewardEventRow event = event(id, true);
        requireOrganizer(event, actor);
        requireEditable(event);
        boolean cash = body.kind().equals("cash");
        if (cash ? body.amountFen() == null || body.goodsName() != null || body.quantity() != null
            : body.amountFen() != null || body.goodsName() == null || body.goodsName().isBlank()
                || body.quantity() == null)
            throw Problems.of(HttpStatus.BAD_REQUEST, "请完整填写现金金额或实物名称与数量");
        if (cash && items.sumAllocated(id) + body.amountFen() > records.selectPool(id))
            throw Problems.of(HttpStatus.CONFLICT, "分配金额超过已确认奖池");
        var item = new EventPrizeItem();
        item.setEventId(id);
        item.setFinalRank(body.rank());
        item.setKind(body.kind());
        item.setAmountFen(body.amountFen());
        item.setGoodsName(body.goodsName());
        item.setQuantity(body.quantity());
        item.setSponsorLabel(body.sponsor());
        items.insert(item);
        audits.insertRewardAudit(id, actor, "event.reward_item_added", Long.toString(item.getId()));
    }

    @Transactional
    public void remove(long id, long item, String authorization) {
        long actor = accounts.requirePlayer(authorization).id();
        EventRewardEventRow event = event(id, true);
        requireOrganizer(event, actor);
        requireEditable(event);
        if (items.deleteByEventAndId(id, item) > 0)
            audits.insertRewardAudit(id, actor, "event.reward_item_removed", Long.toString(item));
    }

    @Transactional
    public void lock(long id, String authorization) {
        long actor = accounts.requirePlayer(authorization).id();
        EventRewardEventRow event = event(id, true);
        requireOrganizer(event, actor);
        if (locked(event)) return;
        requireEditable(event);
        if (items.sumAllocated(id) > records.selectPool(id))
            throw Problems.of(HttpStatus.CONFLICT, "分配金额超过已确认奖池");
        items.lock(id);
        audits.insertRewardAudit(id, actor, "event.reward_plan_locked", Long.toString(id));
    }

    @Transactional
    public void update(long id, long payout, EventRewardUpdate body, String authorization) {
        long actor = accounts.requirePlayer(authorization).id();
        EventRewardEventRow event = event(id, true);
        requireOrganizer(event, actor);
        if (!payoutEditable(event)) throw Problems.of(HttpStatus.CONFLICT, "赛事成绩尚未公示");
        String previous = records.selectStatus(id, payout);
        if (previous == null) throw Problems.of(HttpStatus.NOT_FOUND, "奖励记录不存在");
        if (previous.equals("issued") && body.status().equals("issued")) return;
        if (previous.equals("issued") || previous.equals("void"))
            throw Problems.of(HttpStatus.CONFLICT, "已发放或作废的奖励不可修改");
        records.updateStatus(id, payout, body.status(), body.note(), actor);
        audits.insertRewardAudit(id, actor, "event.reward_" + body.status(), Long.toString(payout));
    }

    /** 赛事开赛时自动锁定方案；已锁或未开赛时什么都不做。 */
    public void lockAtStart(long event) {
        records.lockAtStart(event);
    }

    /** 成绩公示后按方案项和最终名次生成发放记录。 */
    public void createPayouts(long event) {
        records.createPayouts(event);
    }

    private EventRewardEventRow event(long id, boolean lock) {
        EventRewardEventRow event = records.selectEvent(id, lock);
        if (event == null) throw Problems.of(HttpStatus.NOT_FOUND, "赛事不存在");
        return event;
    }

    private static boolean payoutEditable(EventRewardEventRow event) {
        return PAYOUT_EDITABLE_STATUS.contains(event.status());
    }

    // starts_at 可空，「开赛前」表达式会算出 NULL；原实现用 rs.getBoolean 对 NULL 取 false。
    private static boolean locked(EventRewardEventRow event) {
        return Boolean.TRUE.equals(event.locked());
    }

    private static boolean beforeStart(EventRewardEventRow event) {
        return Boolean.TRUE.equals(event.beforeStart());
    }

    private static boolean editable(EventRewardEventRow event) {
        return !locked(event) && beforeStart(event) && EDITABLE_STATUS.contains(event.status());
    }

    private static void requireEditable(EventRewardEventRow event) {
        if (!editable(event)) throw Problems.of(HttpStatus.CONFLICT, "仅能在开赛前编辑未锁定的奖励方案");
    }

    private void requireOrganizer(EventRewardEventRow event, long actor) {
        if (!accounts.canManageEvent(actor, event.organizer()))
            throw Problems.of(HttpStatus.FORBIDDEN, "仅主办方或协办管理员可以管理奖励");
    }
}
