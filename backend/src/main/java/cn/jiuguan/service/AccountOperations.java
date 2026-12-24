package cn.jiuguan.service;

import cn.jiuguan.achievement.CrownLedger;

import static cn.jiuguan.service.OperationsSupport.check;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import cn.jiuguan.EventScoreSocket;
import cn.jiuguan.common.DrawEntry;

@RestController
public class AccountOperations {
    private final CrownLedger ledger;
    private final OperationsSupport ops;
    private final JdbcTemplate db;
    AccountOperations(CrownLedger ledger, OperationsSupport ops) {
        this.ledger=ledger; this.ops=ops; db=ops.db; }

    record Consent(String source,String target,Boolean cancel) {}
    @PostMapping("/api/v1/me/merge-consent")
    @Transactional
    public Map<String,Boolean> consent(@RequestHeader("Authorization") String auth,@RequestBody Consent form) {
        long user=ops.accounts.requirePlayer(auth).id();
        db.update("DELETE FROM account_merge_consents WHERE user_id=?",user);
        if (!Boolean.TRUE.equals(form.cancel())) {
            check(db.update("""
                INSERT INTO account_merge_consents
                SELECT ?,s.id,t.id,s.game_id,t.game_id,UTC_TIMESTAMP(6)+INTERVAL 15 MINUTE
                FROM app_users s JOIN app_users t ON s.id<>t.id
                WHERE s.game_id=? AND t.game_id=? AND ? IN(s.id,t.id)
                  AND s.status='active' AND t.status='active' AND NOT s.is_platform_admin AND NOT t.is_platform_admin
                """,user,form.source(),form.target(),user)==1,"请核对两个完整战网 ID，且其中一个必须是当前账号") ;
        }
        return Map.of("approved",!Boolean.TRUE.equals(form.cancel()));
    }

    record Merge(long source,long target, String reason,String preview) {}
    @PostMapping("/api/v1/admin/account-merge")
    @Transactional
    public Map<String,Object> merge(@RequestHeader("Authorization") String auth,@RequestBody Merge form) {
        long actor=ops.accounts.requireAdministrator(auth).id(), s=form.source(), t=form.target();
        var pair=db.queryForList("""
            SELECT id,game_id FROM app_users WHERE id IN(?,?) AND status='active' AND NOT is_platform_admin ORDER BY id FOR UPDATE
            """,s,t);
        check(pair.size()==2,"请选择两个不同的正常玩家账号");
        var summary=db.queryForList("""
            SELECT a.id,a.game_id tag,
            (SELECT COUNT(*) FROM car_round_players p JOIN car_rounds r ON r.id=p.round_id WHERE p.user_id=a.id AND r.status='confirmed' AND p.excluded_at IS NULL) games,
            (SELECT COUNT(*) FROM event_registrations WHERE user_id=a.id AND status='confirmed') events,
            (SELECT COUNT(*) FROM auth_identities WHERE user_id=a.id AND provider='wechat_mini') wx,
            (SELECT COUNT(*) FROM web_credentials WHERE user_id=a.id) web
            FROM app_users a WHERE id IN(?,?) ORDER BY a.id=? DESC
            """,s,t,s);
        var approvals=db.queryForList("""
            SELECT c.user_id FROM account_merge_consents c JOIN app_users a ON a.id=c.source_id AND a.game_id=c.source_tag
            JOIN app_users b ON b.id=c.target_id AND b.game_id=c.target_tag
            WHERE c.source_id=? AND c.target_id=? AND c.user_id IN(?,?) AND c.expires_at>UTC_TIMESTAMP(6) FOR UPDATE
            """,s,t,s,t);
        check(ops.count("SELECT COUNT(*) FROM auth_identities WHERE user_id=? AND provider='wechat_mini'",s)==1
            && ops.count("SELECT COUNT(*) FROM auth_identities WHERE user_id=? AND provider='wechat_mini'",t)==0
            && ops.count("SELECT COUNT(*) FROM web_credentials WHERE user_id=?",t)==1
            && ops.count("SELECT COUNT(*) FROM web_credentials WHERE user_id=?",s)==0,
            "仅支持微信单登录账号并入未绑定微信的网页账号");
        check(ops.count("SELECT COUNT(*) FROM car_members a JOIN car_members b USING(car_id) WHERE a.user_id=? AND b.user_id=?",s,t)==0,
            "两个账号存在同车记录，需人工核对");
        check(ops.count("SELECT COUNT(*) FROM car_members a JOIN car_sessions c ON c.id=a.car_id WHERE a.user_id IN(?,?) AND c.status IN('locked','recruiting')",s,t)==0,
            "请先完成进行中的车队");
        check(ops.count("SELECT COUNT(*) FROM events WHERE organizer_id=?",s)==0,"来源账号有主办赛事，需人工核对");
        check(ops.count("""
            SELECT COUNT(*) FROM event_registrations a JOIN event_registrations b USING(event_id)
            WHERE a.user_id=? AND b.user_id=? AND a.status IN ('confirmed','waitlisted')
              AND (b.status IN ('confirmed','waitlisted') OR b.team_id IS NOT NULL OR EXISTS(SELECT 1 FROM event_draw_entries WHERE registration_id=b.id))
            """,s,t)==0,"双方存在参赛冲突，请先核对分桌和报名");
        check(ops.count("""
            SELECT COUNT(*) FROM event_registrations a JOIN event_registrations b USING(event_id)
            JOIN event_table_seats x ON x.registration_id=a.id JOIN event_game_results r ON r.seat_id=x.id
            WHERE a.user_id=? AND b.user_id=? AND a.status IN('removed','withdrawn')
            """,s,t)==0,"重复赛事有历史成绩，请人工核对");
        String preview=s+"-"+t+"-"+UUID.nameUUIDFromBytes(summary.toString().getBytes(java.nio.charset.StandardCharsets.UTF_8));
        if(form.preview()==null) return Map.of("accounts",summary,"approved",approvals.size(),"preview",preview);
        check(preview.equals(form.preview()) && approvals.size()==2,"预览已变化或未取得双方有效授权，请重新预览");
        check(form.reason()!=null && !form.reason().isBlank(),"请填写合并原因");
        // 归档目标账号已退出且从未分桌的重复报名。
        db.update("""
            INSERT INTO audit_events(actor_id,action,object_type,object_key,event_id,before_data)
            SELECT ?,'account.registration_archived','player',?,b.event_id,JSON_OBJECT('id',b.id,'status',b.status,'appliedAt',b.applied_at,'confirmedAt',b.confirmed_at)
            FROM event_registrations a JOIN event_registrations b USING(event_id)
            WHERE a.user_id=? AND b.user_id=? AND a.status IN ('confirmed','waitlisted')
            """,actor,""+t,s,t);
        db.update("""
            DELETE b FROM event_registrations a JOIN event_registrations b USING(event_id)
            WHERE a.user_id=? AND b.user_id=? AND b.status IN('removed','withdrawn') AND a.status IN ('confirmed','waitlisted')
            """,s,t);
        db.update("UPDATE event_registrations a LEFT JOIN event_registrations b ON a.event_id=b.event_id AND b.user_id=? SET a.user_id=? WHERE a.user_id=? AND b.id IS NULL",t,t,s);
        // 用新会员行保持复合外键有效，不关闭外键检查。
        db.update("""
            INSERT INTO car_members(car_id,user_id,joined_at,left_at,removal_kind,removed_by)
            SELECT car_id,?,joined_at,left_at,removal_kind,removed_by FROM car_members WHERE user_id=?
            """,t,s);
        db.update("""
            UPDATE car_round_players p JOIN car_members old ON old.id=p.membership_id
              JOIN car_members m ON m.car_id=p.car_id AND m.user_id=? AND m.joined_at=old.joined_at
            SET p.user_id=?,p.membership_id=m.id WHERE p.user_id=?
            """,t,t,s);
        db.update("DELETE FROM car_members WHERE user_id=?",s);
        db.update("UPDATE car_sessions SET captain_id=? WHERE captain_id=?",t,s);
        db.update("UPDATE season_hosted_rounds SET captain_id=? WHERE captain_id=?",t,s);
        db.update("UPDATE car_rounds SET confirmed_by=? WHERE confirmed_by=?",t,s);
        db.update("UPDATE community_pool_donations SET submitted_by=? WHERE submitted_by=?",t,s);
        db.update("UPDATE event_sponsorships SET submitted_by=? WHERE submitted_by=?",t,s);
        db.update("UPDATE web_reminder_inbox a LEFT JOIN web_reminder_inbox b ON b.user_id=? AND a.kind=b.kind AND a.target_id=b.target_id AND a.occurred_at=b.occurred_at SET a.user_id=? WHERE a.user_id=? AND b.id IS NULL",t,t,s);
        db.update("UPDATE event_wechat_reminders SET user_id=? WHERE user_id=? AND state='pending'",t,s);
        db.update("DELETE FROM user_sessions WHERE user_id IN(?,?)",s,t);
        check(db.update("UPDATE auth_identities SET user_id=? WHERE user_id=? AND provider='wechat_mini'",t,s)==1,"绑定信息已变更");
        db.update("UPDATE app_users SET status='closed' WHERE id=?",s);
        db.update("DELETE FROM account_merge_consents WHERE source_id IN(?,?) OR target_id IN(?,?)",s,t,s,t);
        ops.rebuild(List.of(t));
        ledger.merge(s,t);
        if(ops.count("SELECT COUNT(*) FROM car_rounds r JOIN car_sessions c ON c.id=r.car_id WHERE COALESCE(r.confirmed_by,c.captain_id)=? AND r.status='confirmed' AND (SELECT COUNT(DISTINCT p.`rank`) FROM car_round_players p WHERE p.round_id=r.id AND p.excluded_at IS NULL)=8",t)>=10)
            ops.progress.awardGoldenDriver(t);
        ops.audit(actor,"account.merged","player",t,"来源 #"+s+" → #"+t+" "+form.reason());
        return Map.of("merged",true);
    }

    @GetMapping("/api/v1/admin/deliveries")
    public List<Map<String,Object>> notifications(@RequestHeader("Authorization") String auth,@RequestParam(required=false) Long user) {
        ops.accounts.requireAdministrator(auth);
        return db.queryForList("""
            SELECT kind,target,user_id uid,state,attempts,uncertain,DATE_FORMAT(updated_at+INTERVAL 8 HOUR,'%m-%d %H:%i') stamp FROM (
              SELECT '赛事' kind,event_id target,user_id,state,attempts,uncertain,updated_at FROM event_wechat_reminders
              UNION ALL SELECT '车队',car_id,user_id,state,attempts,uncertain,updated_at FROM car_wechat_reminders
            ) d WHERE (? IS NULL OR user_id=?) ORDER BY updated_at DESC LIMIT 60
            """,user,user);
    }
}
