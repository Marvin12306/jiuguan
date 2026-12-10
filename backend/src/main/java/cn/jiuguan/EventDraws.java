package cn.jiuguan;

import java.security.SecureRandom;
import java.util.*;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Component
class DrawSchedule {
    private final JdbcClient db;
    private final EventDraws draws;

    DrawSchedule(JdbcClient db,EventDraws draws) {
        this.db=db;
        this.draws=draws;
    }

    @Scheduled(fixedDelayString="${JIUGUAN_DRAW_INTERVAL_MS:5000}")
    void scan() {
        var due=db.sql("""
            SELECT id FROM events WHERE status='registration_open' AND signup_closes_at<=UTC_TIMESTAMP(6)
            ORDER BY signup_closes_at,id LIMIT 100
            """).query(Long.class).list();
        for (long id:due) {
            try { draws.closeAndDraw(id); }
            catch (RuntimeException error) { LoggerFactory.getLogger(DrawSchedule.class).error("赛事 {} 截止抽签失败",id,error); }
        }
    }
}

@Service
public class EventDraws {
    private final JdbcClient db;
    private final EventTeams teams;
    private final SecureRandom random=new SecureRandom();

    private final EventScoreSocket socket;

    EventDraws(JdbcClient db, EventTeams teams, EventScoreSocket socket) {
        this.db=db;
        this.teams=teams;
        this.socket=socket;
    }

    private record Rule(long version,int regular,int advance,boolean single,Integer finalGames,Integer threshold,boolean custom) {}
    public record Entry(long registration,String gameId,Long teamId) {
        public Entry(long registration,String gameId) { this(registration,gameId,null); }
    }

    @Transactional
    void closeAndDraw(long event) {
        boolean due=db.sql("""
            SELECT status='registration_open' AND signup_closes_at<=UTC_TIMESTAMP(6)
            FROM events WHERE id=? FOR UPDATE
            """).param(event).query(Boolean.class).optional().orElse(false);
        if (!due) return;
        Rule rule=db.sql("""
            SELECT v.id,CAST(v.rules->>'$.regularGames' AS UNSIGNED),t.advance_per_table,
                   t.single_table,t.final_games,t.final_threshold,(t.owner_id IS NOT NULL OR t.check_threshold IS NOT NULL)
            FROM events e JOIN event_rule_versions v ON v.id=e.active_rule_version_id
            JOIN event_rule_templates t ON t.id=v.template_id WHERE e.id=?
            """).param(event).query((rs,row)->new Rule(rs.getLong(1),rs.getInt(2),rs.getInt(3),rs.getBoolean(4),
                rs.getObject(5,Integer.class),rs.getObject(6,Integer.class),rs.getBoolean(7))).single();
        var entries=new ArrayList<>(db.sql("""
            SELECT r.id,u.game_id,r.team_id FROM event_registrations r JOIN app_users u ON u.id=r.user_id
            WHERE r.event_id=? AND r.status='confirmed' AND u.status='active' AND u.game_id IS NOT NULL ORDER BY r.id
            """).param(event).query((rs,row)->new Entry(rs.getLong(1),rs.getString(2),rs.getObject(3,Long.class))).list());
        var settings=db.sql("SELECT team_mode,team_size FROM events WHERE id=?").param(event)
            .query((rs,row)->new EventTeams.Settings(rs.getString(1),rs.getObject(2,Integer.class))).single();
        boolean instantNotFull=db.sql("SELECT instant_event AND capacity>? FROM events WHERE id=?")
            .params(entries.size(),event).query(Boolean.class).single();
        String issue=instantNotFull?"即时赛事报名结束时未满员，未开赛":teams.validateDraw(event,settings,entries);
        publish(event,1,rule,entries,"cutoff",settings,issue);
    }

    public void drawNext(long event,long version,int stageNo,List<Entry> entries) {
        Rule rule=db.sql("""
            SELECT v.id,CAST(v.rules->>'$.regularGames' AS UNSIGNED),
                   CAST(v.rules->>'$.advancePerTable' AS UNSIGNED),t.single_table,t.final_games,t.final_threshold,(t.owner_id IS NOT NULL OR t.check_threshold IS NOT NULL)
            FROM event_rule_versions v JOIN event_rule_templates t ON t.id=v.template_id WHERE v.id=?
            """).param(version).query((rs,row)->new Rule(rs.getLong(1),rs.getInt(2),rs.getInt(3),rs.getBoolean(4),
                rs.getObject(5,Integer.class),rs.getObject(6,Integer.class),rs.getBoolean(7))).single();
        publish(event,stageNo,rule,new ArrayList<>(entries),"advanced",null,null);
    }

    private void publish(long event,int stageNo,Rule rule,ArrayList<Entry> entries,String source,
                         EventTeams.Settings settings,String teamIssue) {
        record TeamRules(boolean together,boolean advanceByTeamScore,Integer size) {}
        var team=db.sql("SELECT teammates_together,advance_by_team_score,team_size FROM events WHERE id=?")
            .param(event).query((rs,row)->new TeamRules(rs.getBoolean(1),rs.getBoolean(2),rs.getObject(3,Integer.class))).single();
        boolean together=team.together() && (stageNo==1 || team.advanceByTeamScore());
        int count=entries.size();
        int tables=Math.max(1,(count+7)/8);
        boolean finalStage=rule.single()||tables==1;
        if (team.advanceByTeamScore() && !finalStage && count>0
                && !EventTemplates.canReachTeamFinal(count,rule.advance(),team.size()))
            teamIssue="有效选手人数无法按团队配额分桌并晋级至八人决赛";
        if (together && count%8!=0)
            teamIssue="有效选手人数不是 8 的倍数，无法安排同队选手同桌";
        boolean blocked=teamIssue!=null || (finalStage?count!=8||(rule.custom()&&!rule.single()&&stageNo==1)
            :count/tables<=rule.advance()||rule.custom()&&!EventTemplates.canReachFinal(count,rule.advance()));
        Integer gameLimit=finalStage?rule.finalGames():Integer.valueOf(rule.regular());
        Integer threshold=finalStage?rule.threshold():null;
        String kind=finalStage?"final":"qualifier";
        String stageStatus=blocked?"pending":"drawn";
        var pendingStage=db.sql("SELECT id FROM event_stages WHERE event_id=? AND stage_no=? AND status='pending'")
            .params(event,stageNo).query(Long.class).optional();
        long stage;
        int revision;
        if (pendingStage.isPresent()) {
            stage=pendingStage.get();
            revision=db.sql("SELECT COALESCE(MAX(revision),0)+1 FROM event_draws WHERE stage_id=?")
                .param(stage).query(Integer.class).single();
            db.sql("UPDATE event_stages SET kind=?,game_limit=?,points_threshold=?,status=? WHERE id=?")
                .param(1,kind).param(2,gameLimit,java.sql.Types.SMALLINT)
                .param(3,threshold,java.sql.Types.SMALLINT).param(4,stageStatus).param(5,stage).update();
        } else {
            revision=1;
            stage=Ids.insert(db.sql("""
                INSERT INTO event_stages(event_id,rule_version_id,stage_no,kind,game_limit,points_threshold,status)
                VALUES (?,?,?,?,?,?,?)
                """).param(event).param(rule.version()).param(stageNo).param(kind)
                .param(5,gameLimit,java.sql.Types.SMALLINT).param(6,threshold,java.sql.Types.SMALLINT).param(7,stageStatus));
        }
        long seed=random.nextLong();
        String reason=teamIssue!=null?teamIssue:blocked?"有效报名人数不足以按已公示赛制完成分桌":
            revision>1?"报名延期后重新分桌":null;
        String requestKey="stage:"+stageNo+(revision==1?"":":"+revision);
        long draw=Ids.insert(db.sql("""
            INSERT INTO event_draws(event_id,stage_id,rule_version_id,revision,status,request_key,algorithm_version,
                                   random_seed,reason,published_at)
            VALUES (?,?,?,?,?,?,'shuffle-v1',?,?,IF(?='published',UTC_TIMESTAMP(6),NULL))
            """).param(event).param(stage).param(rule.version()).param(revision).param(blocked?"blocked":"published")
            .param(requestKey).param(Long.toString(seed)).param(8,reason,java.sql.Types.VARCHAR).param(9,blocked?"blocked":"published"));
        for(Entry entry:entries) {
            db.sql("""
                INSERT INTO event_draw_entries(draw_id,event_id,registration_id,game_id_snapshot,source)
                VALUES (?,?,?,?,?)
                """).params(draw,event,entry.registration(),entry.gameId(),source).update();
        }
        if (!blocked) {
            if (settings!=null && settings.mode().equals("random"))
                teams.assignRandom(event,settings.size(),entries,new Random(seed).nextLong());
            Collections.shuffle(entries,new Random(seed));
            if(together) {
                var rosters=new LinkedHashMap<Long,List<Entry>>();
                var teamIds=db.sql("SELECT id,team_id FROM event_registrations WHERE event_id=? AND team_id IS NOT NULL")
                    .param(event).query((rs,row)->Map.entry(rs.getLong(1),rs.getLong(2))).list();
                var byRegistration=new HashMap<Long,Long>();
                teamIds.forEach(pair->byRegistration.put(pair.getKey(),pair.getValue()));
                for(Entry entry:entries)
                    rosters.computeIfAbsent(byRegistration.get(entry.registration()),key->new ArrayList<>()).add(entry);
                entries.clear();
                rosters.values().forEach(entries::addAll);
            }
            int offset=0;
            for(int i=0;i<tables;i++) {
                int size=count/tables+(i<count%tables?1:0);
                long table=Ids.insert(db.sql("""
                    INSERT INTO event_tables(draw_id,table_no,expected_players,advance_count) VALUES (?,?,?,?)
                    """).params(draw,i+1,size,finalStage?0:rule.advance()));
                for(int seat=1;seat<=size;seat++) {
                    db.sql("""
                        INSERT INTO event_table_seats(draw_id,table_id,seat_no,registration_id) VALUES (?,?,?,?)
                        """).params(draw,table,seat,entries.get(offset++).registration()).update();
                }
            }
        }
        db.sql("UPDATE events SET status=?,signup_locked_at=COALESCE(signup_locked_at,UTC_TIMESTAMP(6)) WHERE id=?")
            .params(blocked?"draw_blocked":"drawn",event).update();
        db.sql("INSERT INTO audit_events(event_id,action,object_type,object_key) VALUES (?,?,'event_draw',?)")
            .params(event,blocked?"event.draw_blocked":"event.draw_published",Long.toString(draw)).update();
        socket.changedAfterCommit(event);
    }
}
