package cn.jiuguan;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.sql.Types;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import cn.jiuguan.service.AccountService;

@RestController
@RequestMapping("/api/v1/events/{id}/rewards")
public class EventRewards {
    private final JdbcClient db;
    private final AccountService accounts;

    EventRewards(JdbcClient db,AccountService accounts) {
        this.db=db;
        this.accounts=accounts;
    }

    record Item(String id,int rank,String kind,Long amountFen,String goodsName,Integer quantity,String sponsor) {}
    record Payout(String id,int rank,String name,String kind,Long amountFen,String goodsName,Integer quantity,String status,String note) {}
    record Plan(boolean locked,boolean editable,boolean organizer,boolean payoutEditable,long allocatedFen,List<Item> items,List<Payout> payouts) {}
    record Create(@NotNull @Min(1) @Max(8) Integer rank,@NotNull @Pattern(regexp="cash|goods") String kind,
                  @Min(1) @Max(100000000) Long amountFen,@Size(max=160) String goodsName,
                  @Min(1) @Max(10000) Integer quantity,@Size(max=160) String sponsor) {}
    record Update(@NotNull @Pattern(regexp="issued|exception|pending") String status,@Size(max=1000) String note) {}
    private record Event(long organizer,boolean locked,boolean beforeStart,String status) {}

    @GetMapping
    @Transactional(readOnly=true)
    Plan view(@PathVariable long id,@RequestHeader(value="Authorization",required=false) String auth) {
        Event event=event(id,false);
        boolean organizer=auth!=null&&accounts.canManageEvent(accounts.requirePlayer(auth).id(),event.organizer());
        List<Item> items=db.sql("""
            SELECT id,final_rank,kind,amount_fen,goods_name,quantity,sponsor_label
            FROM event_prize_items WHERE event_id=? ORDER BY final_rank,kind,id
            """).param(id).query((rs,row)->new Item(rs.getString(1),rs.getInt(2),rs.getString(3),rs.getObject(4,Long.class),
                rs.getString(5),rs.getObject(6,Integer.class),rs.getString(7))).list();
        var payouts=db.sql("""
            SELECT rr.id,p.final_rank,u.display_name,p.kind,p.amount_fen,p.goods_name,p.quantity,rr.status,rr.note
            FROM event_reward_records rr JOIN event_prize_items p ON p.id=rr.prize_item_id
            JOIN event_final_results f ON f.id=rr.final_result_id JOIN event_registrations r ON r.id=f.registration_id
            JOIN app_users u ON u.id=r.user_id WHERE rr.event_id=? AND rr.status<>'void' ORDER BY p.final_rank,p.id
            """).param(id).query((rs,row)->new Payout(rs.getString(1),rs.getInt(2),rs.getString(3),rs.getString(4),
                rs.getObject(5,Long.class),rs.getString(6),rs.getObject(7,Integer.class),rs.getString(8),organizer?rs.getString(9):null)).list();
        return new Plan(event.locked()||!event.beforeStart(),organizer&&editable(event),organizer,organizer&&payoutEditable(event),
            items.stream().map(Item::amountFen).filter(java.util.Objects::nonNull).mapToLong(Long::longValue).sum(),items,payouts);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    void add(@PathVariable long id,@RequestBody @Valid Create body,@RequestHeader(value="Authorization",required=false) String auth) {
        long actor=accounts.requirePlayer(auth).id();
        Event event=event(id,true);
        requireOrganizer(event,actor);
        requireEditable(event);
        boolean cash=body.kind().equals("cash");
        if (cash ? body.amountFen()==null||body.goodsName()!=null||body.quantity()!=null
            : body.amountFen()!=null||body.goodsName()==null||body.goodsName().isBlank()||body.quantity()==null)
            throw error(HttpStatus.BAD_REQUEST,"请完整填写现金金额或实物名称与数量");
        if(cash && allocated(id)+body.amountFen()>pool(id)) throw error(HttpStatus.CONFLICT,"分配金额超过已确认奖池");
        long item=Ids.insert(db.sql("""
            INSERT INTO event_prize_items(event_id,final_rank,kind,amount_fen,goods_name,quantity,sponsor_label)
            VALUES (?,?,?,?,?,?,?)
            """).params(id,body.rank(),body.kind()).param(4,body.amountFen(),Types.BIGINT)
            .param(5,body.goodsName(),Types.VARCHAR).param(6,body.quantity(),Types.INTEGER).param(7,body.sponsor(),Types.VARCHAR));
        audit(id,actor,"event.reward_item_added",item);
    }

    @DeleteMapping("/{item}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    void remove(@PathVariable long id,@PathVariable long item,@RequestHeader(value="Authorization",required=false) String auth) {
        long actor=accounts.requirePlayer(auth).id();
        Event event=event(id,true);
        requireOrganizer(event,actor);
        requireEditable(event);
        if(db.sql("DELETE FROM event_prize_items WHERE event_id=? AND id=?").params(id,item).update()>0)
            audit(id,actor,"event.reward_item_removed",item);
    }

    @PostMapping("/lock")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    void lock(@PathVariable long id,@RequestHeader(value="Authorization",required=false) String auth) {
        long actor=accounts.requirePlayer(auth).id();
        Event event=event(id,true);
        requireOrganizer(event,actor);
        if(event.locked()) return;
        requireEditable(event);
        if(allocated(id)>pool(id)) throw error(HttpStatus.CONFLICT,"分配金额超过已确认奖池");
        db.sql("UPDATE events SET prize_locked_at=UTC_TIMESTAMP(6) WHERE id=?").param(id).update();
        audit(id,actor,"event.reward_plan_locked",id);
    }

    @PutMapping("/payouts/{payout}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    void update(@PathVariable long id,@PathVariable long payout,@RequestBody @Valid Update body,
                @RequestHeader(value="Authorization",required=false) String auth) {
        long actor=accounts.requirePlayer(auth).id();
        Event event=event(id,true);
        requireOrganizer(event,actor);
        if(!payoutEditable(event)) throw error(HttpStatus.CONFLICT,"赛事成绩尚未公示");
        String previous=db.sql("SELECT status FROM event_reward_records WHERE event_id=? AND id=?")
            .params(id,payout).query(String.class).optional().orElseThrow(()->error(HttpStatus.NOT_FOUND,"奖励记录不存在"));
        if(previous.equals("issued")&&body.status().equals("issued")) return;
        if(previous.equals("issued")||previous.equals("void")) throw error(HttpStatus.CONFLICT,"已发放或作废的奖励不可修改");
        db.sql("""
            UPDATE event_reward_records SET status=?,note=?,recorded_by=?,issued_at=IF(?='issued',UTC_TIMESTAMP(6),NULL)
            WHERE event_id=? AND id=?
            """).param(body.status()).param(2,body.note(),Types.VARCHAR).param(3,actor).param(4,body.status())
                .param(5,id).param(6,payout).update();
        audit(id,actor,"event.reward_"+body.status(),payout);
    }

    public void lockAtStart(long event) {
        db.sql("""
            UPDATE events SET prize_locked_at=starts_at
            WHERE id=? AND prize_locked_at IS NULL AND starts_at<=UTC_TIMESTAMP(6)
              AND status IN ('drawn','running')
            """).param(event).update();
    }

    public void createPayouts(long event) {
        db.sql("""
            INSERT INTO event_reward_records(event_id,prize_item_id,final_result_id)
            SELECT p.event_id,p.id,f.id FROM event_prize_items p JOIN events ev ON ev.id=p.event_id
            JOIN event_final_results f ON f.event_id=p.event_id AND f.final_rank=p.final_rank AND f.result_revision=1
            WHERE p.event_id=? AND ev.prize_locked_at IS NOT NULL
            """).param(event).update();
    }

    private Event event(long id,boolean lock) {
        return db.sql("""
            SELECT organizer_id,prize_locked_at IS NOT NULL,starts_at>UTC_TIMESTAMP(6),status
            FROM events WHERE id=?
            """+(lock?" FOR UPDATE":"")).param(id)
            .query((rs,row)->new Event(rs.getLong(1),rs.getBoolean(2),rs.getBoolean(3),rs.getString(4))).optional()
            .orElseThrow(()->error(HttpStatus.NOT_FOUND,"赛事不存在"));
    }
    private long allocated(long id) {
        return db.sql("SELECT COALESCE(SUM(amount_fen),0) FROM event_prize_items WHERE event_id=?")
            .param(id).query(Long.class).single();
    }
    private long pool(long id) {
        return db.sql("SELECT pool_fen FROM event_prize_balances WHERE event_id=?").param(id).query(Long.class).single();
    }
    private static boolean payoutEditable(Event event) {
        return List.of("results_public","completed").contains(event.status());
    }
    private static boolean editable(Event event) {
        return !event.locked()&&event.beforeStart()&&List.of("registration_open","drawn","draw_blocked").contains(event.status());
    }
    private static void requireEditable(Event event) {
        if(!editable(event)) throw error(HttpStatus.CONFLICT,"仅能在开赛前编辑未锁定的奖励方案");
    }
    private void requireOrganizer(Event event,long actor) {
        if(!accounts.canManageEvent(actor,event.organizer())) throw error(HttpStatus.FORBIDDEN,"仅主办方或协办管理员可以管理奖励");
    }
    private void audit(long event,long actor,String action,long target) {
        db.sql("INSERT INTO audit_events(event_id,actor_id,action,object_type,object_key) VALUES (?,?,?,'event_reward',?)")
            .params(event,actor,action,Long.toString(target)).update();
    }
    private static ResponseStatusException error(HttpStatus status,String message) {
        return new ResponseStatusException(status,message);
    }
}
