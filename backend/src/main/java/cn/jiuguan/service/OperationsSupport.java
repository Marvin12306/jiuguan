package cn.jiuguan.service;

import cn.jiuguan.common.Problems;
import cn.jiuguan.common.Player;
import cn.jiuguan.WebSurface;
import cn.jiuguan.mapper.PlayerAchievementMapper;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

@Component
public class OperationsSupport {
    final JdbcTemplate db;
    final AccountService accounts;
    final WebSurface surface;
    final PlayerAchievementMapper progress;

    OperationsSupport(JdbcTemplate db, AccountService accounts, WebSurface surface, PlayerAchievementMapper progress) {
        this.db=db;
        this.accounts=accounts;
        this.surface=surface;
        this.progress=progress;
    }

    static void check(boolean valid,String hint) {
        if (!valid) throw Problems.of(HttpStatus.CONFLICT,hint);
    }

    long count(String sql,Object... args) {
        return db.queryForObject(sql,Long.class,args);
    }

    Player manager(long event,String auth) {
        var actor=surface.admin()?accounts.requireAdministrator(auth):accounts.requirePlayer(auth);
        var organizers=db.queryForList("SELECT organizer_id FROM events WHERE id=? FOR UPDATE",Long.class,event);
        if (organizers.isEmpty() || (!actor.platformAdmin() && organizers.getFirst()!=actor.id()))
            throw Problems.of(HttpStatus.FORBIDDEN,"仅主办方或管理员可操作");
        return actor;
    }

    void audit(long actor,String action,String type,long id,String reason) {
        check(reason!=null && !reason.isBlank() && reason.length()<=2000,"请填写操作原因");
        db.update("INSERT INTO audit_events(actor_id,action,object_type,object_key,event_id,car_id,reason) VALUES(?,?,?,?,?,?,?)",
                actor,action,type,String.valueOf(id),type.equals("event")?id:null,type.equals("car")?id:null,reason);
    }

    // 纠错及合并必须按真实结算顺序重放，不能把两个历史最高值直接相加。
    void rebuild(List<Long> users) {
        String reference=progress.lockReference();
        progress.lockProgress(users);
        for (long user:users) {
            progress.replaceStreaks(user,progress.rebuildStreaks(user));
            db.update("DELETE FROM player_achievement_reference_awards WHERE user_id=?",user);
            for (String ref:db.queryForList("SELECT reference_game_id FROM player_achievement_reference_backfills",String.class))
                if (!ref.isBlank()) progress.backfillReferenceAwards(ref,user);
            if (reference!=null && !reference.isBlank()) progress.backfillReferenceAwards(reference,user);
            db.update("DELETE FROM season_achievement_progress WHERE user_id=?",user);
            db.update("""
                INSERT INTO season_achievement_progress(season_id,user_id,wins_current,wins_best,eighths_current,eighths_best)
                WITH games AS (
                  SELECT h.season_id sid,p.`rank` place,r.confirmed_at at_time,0 src,r.id mid
                  FROM car_round_players p JOIN car_rounds r ON r.id=p.round_id JOIN season_hosted_rounds h ON h.round_id=r.id
                  WHERE p.user_id=? AND r.status='confirmed' AND p.excluded_at IS NULL AND p.`rank` IS NOT NULL
                  UNION ALL
                  SELECT c.id,x.`rank`,g.confirmed_at,1,g.id FROM event_registrations a
                  JOIN event_table_seats s ON s.registration_id=a.id JOIN event_game_results x ON x.seat_id=s.id
                  JOIN event_games g ON g.id=x.game_id JOIN community_seasons c ON g.confirmed_at>=c.starts_at
                    AND (c.ends_at IS NULL OR g.confirmed_at<c.ends_at)
                  WHERE a.user_id=? AND g.status='confirmed' AND x.state='confirmed'
                ), numbered AS (
                  SELECT sid,place,ROW_NUMBER() OVER(PARTITION BY sid ORDER BY at_time DESC,src DESC,mid DESC) n,
                    ROW_NUMBER() OVER(PARTITION BY sid,place ORDER BY at_time DESC,src DESC,mid DESC) m FROM games
                ), runs AS (SELECT sid,place,MIN(n) recent,COUNT(*) len FROM numbered GROUP BY sid,place,n-m)
                SELECT sid,?,MAX(IF(place=1 AND recent=1,len,0)),MAX(IF(place=1,len,0)),
                       MAX(IF(place=8 AND recent=1,len,0)),MAX(IF(place=8,len,0)) FROM runs GROUP BY sid
                """,user,user,user);
        }
    }
}
