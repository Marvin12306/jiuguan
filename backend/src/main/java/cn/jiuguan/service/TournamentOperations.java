package cn.jiuguan.service;

import static cn.jiuguan.service.OperationsSupport.check;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import cn.jiuguan.EventScoreSocket;
import cn.jiuguan.common.DrawEntry;

@RestController
@RequestMapping({"/api/v1/operations/events/{event}","/api/v1/admin/operations/events/{event}"})
public class TournamentOperations {
    private final OperationsSupport ops;
    private final JdbcTemplate db;
    private final EventScoreSocket socket;
    private final EventScoreService scores;
    private final EventDrawService draws;

    TournamentOperations(OperationsSupport ops,EventScoreSocket socket,EventScoreService scores,EventDrawService draws) {
        this.ops=ops; db=ops.db; this.socket=socket; this.scores=scores; this.draws=draws;
    }

    record Stage(long id,long draw,int number,long version,boolean individual,boolean regular,
                 boolean review,boolean due,boolean optIn,boolean reported,boolean rotating) {}
    private Stage current(long event) {
        var list=db.query("""
            SELECT s.id,d.id,s.stage_no,s.rule_version_id,e.team_mode='individual',s.kind='qualifier',
              s.review_mode,s.review_due,d.reserve_opt_in,
              EXISTS(SELECT 1 FROM event_tables t JOIN event_games g ON g.table_id=t.id WHERE t.draw_id=d.id),
              JSON_VALUE(v.rules,'$.rotationEvery') IS NOT NULL
            FROM event_stages s JOIN event_draws d ON d.stage_id=s.id AND d.status='published'
            JOIN events e ON e.id=s.event_id JOIN event_rule_versions v ON v.id=s.rule_version_id
            WHERE s.event_id=? AND s.status IN('drawn','running') AND e.status IN('drawn','running')
            ORDER BY s.stage_no DESC LIMIT 1
            """,(r,i)->new Stage(r.getLong(1),r.getLong(2),r.getInt(3),r.getLong(4),r.getBoolean(5),
                r.getBoolean(6),r.getBoolean(7),r.getBoolean(8),r.getBoolean(9),r.getBoolean(10),r.getBoolean(11)),event);
        check(!list.isEmpty(),"当前没有可操作的轮次");
        return list.getFirst();
    }

    private List<Map<String,Object>> pool(long event,Stage s) {
        return db.queryForList("""
            SELECT r.id registration,u.display_name name,r.user_id uid,q.stage_points points,
                   COALESCE(c.decision,'pending') decision FROM event_stages p
            JOIN event_stage_standings q ON q.stage_id=p.id AND q.score_revision=1 AND NOT q.advanced
            JOIN event_registrations r ON r.id=q.registration_id AND r.status='confirmed'
            JOIN app_users u ON u.id=r.user_id AND u.status='active'
            LEFT JOIN event_reserve_decisions c ON c.draw_id=? AND c.registration_id=r.id
            WHERE p.event_id=? AND p.stage_no=? AND NOT EXISTS(
              SELECT 1 FROM event_draw_entries WHERE draw_id=? AND registration_id=r.id)
            ORDER BY q.stage_points DESC,r.id
            """,s.draw(),event,s.number()-1,s.draw());
    }

    @GetMapping("/reserve")
    public Map<String,Object> eligibility(@PathVariable long event,@RequestHeader("Authorization") String auth) {
        long user=ops.accounts.requirePlayer(auth).id();
        var s=current(event);
        if(s.individual()) for(var row:pool(event,s))
            if(((Number)row.get("uid")).longValue()==user)
                return Map.of("draw",s.draw(),"decision",row.get("decision"),"optIn",s.optIn());
        return Map.of();
    }

    record Decision(long draw,String decision) {}
    @Transactional
    @PostMapping("/reserve")
    public void reserve(@PathVariable long event,@RequestHeader("Authorization") String auth,@RequestBody Decision input) {
        ops.count("SELECT id FROM events WHERE id=? FOR UPDATE",event);
        var info=eligibility(event,auth);
        check(Objects.equals(info.get("draw"),input.draw()) && Set.of("ready","declined").contains(input.decision()),"递补资格已变化");
        long user=ops.accounts.requirePlayer(auth).id();
        db.update("""
            INSERT INTO event_reserve_decisions(draw_id,registration_id,decision)
            SELECT ?,id,? FROM event_registrations WHERE event_id=? AND user_id=?
            ON DUPLICATE KEY UPDATE decision=?
            """,input.draw(),input.decision(),event,user,input.decision());
        ops.audit(user,"reserve.decision","event",event,input.draw()+" "+input.decision());
        socket.changedAfterCommit("events",event);
    }

    record Change(long draw,String action,int quota,String snapshot,String reason) {}
    @Transactional
    @GetMapping
    public Map<String,Object> preview(@PathVariable long event,@RequestHeader("Authorization") String auth) {
        ops.manager(event,auth);
        var s=current(event);
        long prior=s.number()==1?0:ops.count("SELECT id FROM event_stages WHERE event_id=? AND stage_no=?",event,s.number()-1);
        var previous=prior==0?List.<EventScoreService.Standing>of():scores.overallOrder(prior);
        var active=db.queryForList("""
            SELECT registration_id FROM event_table_seats WHERE draw_id=? AND vacated_at IS NULL ORDER BY table_id,seat_no
            """,Long.class,s.draw());
        var reserves=pool(event,s);
        var order=previous.stream().map(EventScoreService.Standing::registration).toList();
        reserves.sort(Comparator.comparingInt(x->order.indexOf(((Number)x.get("registration")).longValue())));
        var board=scores.overallOrder(s.id());
        var desks=db.queryForList("""
            SELECT t.table_no desk,t.expected_players size,
            (SELECT COUNT(*) FROM event_games g WHERE g.table_id=t.id AND g.status='confirmed') games,
            (SELECT COUNT(*) FROM event_games g JOIN event_game_results x ON x.game_id=g.id
             WHERE g.table_id=t.id AND g.status='open' AND x.state='submitted') filled
            FROM event_tables t WHERE t.draw_id=? ORDER BY t.table_no
            """,s.draw());
        var limits=quotaLimits(s,prior,previous.size(),active.size());
        var snapshot=UUID.nameUUIDFromBytes((s+"|"+previous+"|"+active+"|"+board+"|"+desks+"|"+reserves+"|"+limits)
            .getBytes(java.nio.charset.StandardCharsets.UTF_8)).toString();
        return Map.of("stage",s,"desks",desks,"proposed",s.regular() && s.individual()?scores.proposed(event):List.of(),"previous",previous,"active",active,"reserves",reserves,"board",board,"snapshot",snapshot,"quotaLimits",limits);
    }

    // 等待赛事行锁后读最新的战况，避免在登录鉴权时已经建立旧快照。
    @Transactional(isolation = org.springframework.transaction.annotation.Isolation.READ_COMMITTED)
    @PostMapping
    public void change(@PathVariable long event,@RequestHeader("Authorization") String auth,@RequestBody Change c) {
        long actor=ops.manager(event,auth).id();
        var s=current(event);
        var view=preview(event,auth);
        check(s.draw()==c.draw() && view.get("snapshot").equals(c.snapshot()),"战况已更新，请刷新控制台");
        check(c.reason()!=null && !c.reason().isBlank(),"请填写原因");
        switch(c.action()) {
            case "review","automatic" -> {
                check(s.individual() && s.regular() && !s.due(),"当前轮次不可切换");
                db.update("UPDATE event_stages SET review_mode=? WHERE id=?",c.action().equals("review"),s.id());
            }
            case "publish" -> {
                check(s.due(),"本轮尚未全部完成");
                db.update("UPDATE event_stages SET review_due=0 WHERE id=?",s.id());
                scores.releaseReview(event,actor,s.id());
            }
            case "optIn","default" -> {
                check(s.individual() && s.number()>1,"仅个人赛晋级后可设置");
                db.update("UPDATE event_draws SET reserve_opt_in=? WHERE id=?",c.action().equals("optIn"),s.draw());
            }
            case "quota","retain" -> amend(event,s,c.quota(),actor,c.action().equals("retain"),(QuotaLimits)view.get("quotaLimits"));
            default -> throw cn.jiuguan.common.Problems.of(org.springframework.http.HttpStatus.BAD_REQUEST,"未知操作");
        }
        if(Set.of("publish","quota","retain").contains(c.action())) {
            db.update("""
                INSERT INTO web_reminder_inbox(user_id,kind,target_id,title,occurred_at)
                SELECT DISTINCT r.user_id,'events',e.id,LEFT(CONCAT('【分桌变更】',e.title),160),UTC_TIMESTAMP(6)
                FROM event_registrations r JOIN events e ON e.id=r.event_id
                WHERE r.event_id=? AND r.status='confirmed'
                """,event);
        }
        ops.audit(actor,"event.ops."+c.action(),"event",event,"分桌 "+s.draw()+" 名额 "+c.quota()+" "+c.reason());
        socket.changedAfterCommit("events",event);
    }

    record QuotaLimits(int min,int max,String issue) {
        static QuotaLimits blocked(String message) {return new QuotaLimits(0,0,message);}
    }

    private List<String> advancementPath(Stage s) {
        String raw=db.queryForObject("SELECT JSON_VALUE(rules,'$.advanceTotals') FROM event_rule_versions WHERE id=?",String.class,s.version());
        if(raw!=null) return new ArrayList<>(Arrays.asList(raw.split(",")));
        if(s.number()!=2) return List.of();
        return new ArrayList<>(s.regular()?List.of("8","8"):List.of("8"));
    }

    // 预览和提交读取同一组限制。用户可以更改上轮晋级人数，但不能因此跳过下一轮。
    private QuotaLimits quotaLimits(Stage s,long prior,int previous,int active) {
        if(!s.individual() || s.number()<2 || s.rotating() || s.reported())
            return QuotaLimits.blocked("仅支持个人固定分桌赛下一轮报分前调整");
        if(ops.count("""
            SELECT COUNT(*) FROM event_table_seats a LEFT JOIN event_stage_standings q
            ON q.stage_id=? AND q.registration_id=a.registration_id AND q.advanced
            WHERE a.draw_id=? AND (a.vacated_at IS NOT NULL OR q.id IS NULL)
            """,prior,s.draw())>0 || ops.count("SELECT COUNT(*) FROM event_reserve_decisions WHERE draw_id=?",s.draw())>0)
            return QuotaLimits.blocked("已有替补或意向记录，不能直接重排");
        if(ops.count("SELECT COUNT(*) FROM event_stage_standings WHERE stage_id=? AND score_revision=1 AND advanced",prior)!=active)
            return QuotaLimits.blocked("有空缺席位，请先处理替补");
        var path=advancementPath(s);
        int index=s.number()-2;
        if(path.isEmpty()) return QuotaLimits.blocked("每桌晋级仅支持首轮转换");
        if(path.size()<=index || (s.regular() && path.size()<=index+1))
            return QuotaLimits.blocked("晋级规则与轮次不符，不能调整");
        int min=s.regular()?Math.max(8,Integer.parseInt(path.get(index+1))+1):8;
        int max=Math.min(previous-1,s.regular()?248:8);
        return min<=max?new QuotaLimits(min,max,""):QuotaLimits.blocked("当前轮次没有可用的晋级名额");
    }

    private void amend(long event,Stage s,int quota,long actor,boolean retain,QuotaLimits limits) {
        check(s.number()>1 && s.individual() && !s.reported() && !s.rotating(),"仅支持个人固定分桌赛下一轮报分前调整");
        long prior=ops.count("SELECT id FROM event_stages WHERE event_id=? AND stage_no=? AND status='completed'",event,s.number()-1);
        var ordered=scores.overallOrder(prior);
        int active=(int)ops.count("SELECT COUNT(*) FROM event_table_seats WHERE draw_id=? AND vacated_at IS NULL",s.draw());
        check(limits.issue().isEmpty(),limits.issue());
        check(quota>=limits.min() && quota<=limits.max(),"名额须在 "+limits.min()+" 至 "+limits.max()+" 人之间");
        check(!retain || quota>active,"保留座位仅适用于增加晋级名额");
        var path=advancementPath(s);
        int index=s.number()-2;
        path.set(index,String.valueOf(quota));
        db.update("""
            INSERT INTO audit_events(actor_id,action,object_type,object_key,event_id,before_data)
            SELECT ?,'event.quota_before','event',?,?,JSON_OBJECT('rules',rules,'draw',?,
              'advanced',(SELECT JSON_ARRAYAGG(registration_id) FROM event_stage_standings WHERE stage_id=? AND advanced))
            FROM event_rule_versions WHERE id=?
            """,actor,""+event,event,s.draw(),prior,s.version());
        db.update("UPDATE event_rule_versions SET rules=JSON_SET(rules,'$.advanceTotals',?,'$.advancePerTable',NULL) WHERE id=?",String.join(",",path),s.version());
        db.update("UPDATE event_stages SET advance_total=? WHERE id=?",quota,prior);
        db.update("UPDATE event_tables t JOIN event_draws d ON d.id=t.draw_id SET t.advance_count=0 WHERE d.stage_id=? AND d.status='published'",prior);
        var entries=new ArrayList<DrawEntry>();
        int pos=0;
        for(var row:ordered) {
            pos++;
            check(db.update("UPDATE event_stage_standings SET overall_place=?,advanced=?,tie_break_note='总分 → 各局最佳名次 → 最后一局 → 报名编号' WHERE stage_id=? AND registration_id=? AND score_revision=1",
                pos,pos<=quota,prior,row.registration())==1,"成绩记录不完整");
            if(pos<=quota) {
                check(ops.count("SELECT COUNT(*) FROM event_registrations r JOIN app_users u ON r.user_id=u.id WHERE r.id=? AND r.status='confirmed' AND u.status='active'",row.registration())==1,"晋级名单中存在已退赛或受限账号");
                entries.add(new DrawEntry(row.registration(),row.snapshot()));
            }
        }
        if(retain) {
            var desks=db.queryForList("SELECT id FROM event_tables WHERE draw_id=? ORDER BY table_no",Long.class,s.draw());
            check(desks.size()==(quota+7)/8,"桌数已变化，请使用重新分桌");
            var seated=db.queryForList("SELECT registration_id FROM event_table_seats WHERE draw_id=? AND vacated_at IS NULL",Long.class,s.draw());
            var extra=entries.stream().filter(entry->!seated.contains(entry.registration())).toList();
            check(extra.size()+seated.size()==quota,"有原选手不再晋级，请重新分桌");
            int k=0;
            for(int i=0;i<desks.size();i++) {
                long desk=desks.get(i);
                int capacity=quota/desks.size()+(i<quota%desks.size()?1:0);
                var used=db.queryForList("SELECT seat_no FROM event_table_seats WHERE table_id=? AND vacated_at IS NULL",Integer.class,desk);
                check(used.stream().allMatch(n->n<=capacity),"无法保留当前座位，请重新分桌");
                db.update("UPDATE event_tables SET expected_players=?,advance_count=0 WHERE id=?",capacity,desk);
                for(int n=1;n<=capacity;n++) if(!used.contains(n)) {
                    DrawEntry e=extra.get(k++);
                    db.update("INSERT INTO event_draw_entries(draw_id,event_id,registration_id,game_id_snapshot,source) VALUES(?,?,?,?,'advanced')",
                        s.draw(),event,e.registration(),e.gameId());
                    db.update("INSERT INTO event_table_seats(draw_id,table_id,seat_no,registration_id) VALUES(?,?,?,?)",s.draw(),desk,n,e.registration());
                }
            }
            if(s.regular()) db.update("UPDATE event_stages SET advance_total=? WHERE id=?",Integer.valueOf(path.get(index+1)),s.id());
            return;
        }
        db.update("UPDATE event_draws SET status='superseded' WHERE id=?",s.draw());
        db.update("UPDATE event_stages SET status='pending' WHERE id=?",s.id());
        draws.drawNext(event,s.version(),s.number(),entries);
        var after=current(event);
        check(after.id()==s.id() && after.draw()!=s.draw(),"分桌失败，未调整");
        db.update("UPDATE event_draws SET reserve_opt_in=? WHERE id=?",s.optIn(),after.draw());
    }
}
