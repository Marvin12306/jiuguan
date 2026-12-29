package cn.jiuguan.achievement;

import cn.jiuguan.common.Problems;
import cn.jiuguan.achievement.CrownRules.Progress;
import cn.jiuguan.achievement.CrownRules.Reign;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class CrownViews {
    static final Set<String> MAIN=Set.of("kingSlayer","throne","comeback","topFour");
    static final Set<String> OTHER=Set.of("runnerUp","rollerCoaster","allRanks");
    private static final DateTimeFormatter LOCAL_TIME = DateTimeFormatter.ofPattern("MM-dd HH:mm").withZone(ZoneOffset.ofHours(8));
    private final JdbcTemplate db;
    public CrownViews(JdbcTemplate db) { this.db=db; }

    public record Wear(String season,boolean hideCrown,String main,List<String> extras) {}
    public record Badge(boolean king,String main,Map<String,Integer> medals) {
        public Badge withoutMain() {
            if (main==null) return this;
            var extra=new LinkedHashMap<>(medals);
            extra.remove(main);
            return king||!extra.isEmpty()?new Badge(king,null,extra):null;
        }
    }
    private record Record(long id,Progress progress,Wear wear,Reign reign,int version) {
        boolean king() { return reign!=null && reign.holder()==id; }
        Badge badge() {
            var tiers=progress.tiers();
            var medals=new LinkedHashMap<String,Integer>();
            String main=wear.main();
            if(main!=null && tiers.getOrDefault(main,0)>0) medals.put(main,tiers.get(main));
            else main=null;
            for(var key:wear.extras()) if(tiers.getOrDefault(key,0)>0) medals.put(key,tiers.get(key));
            return new Badge(king()&&!wear.hideCrown(),main,medals);
        }
    }

    private List<Record> rows(List<Long> ids,long season) {
        if(ids.isEmpty()) return List.of();
        var params=new ArrayList<Long>();
        if(season!=0) params.add(season);
        params.addAll(ids);
        String query="""
            SELECT u.id,s.season_id,p.state_json,d.main_key,d.extras,d.hide_crown,
                s.holder_id,s.last_played_at,s.defenses,s.archived_rules_version,c.ends_at,
                COALESCE(c.ends_at,UTC_TIMESTAMP(6)) AS as_of
            FROM crown_season s JOIN community_seasons c ON c.id=s.season_id JOIN app_users u ON u.status='active'
            LEFT JOIN crown_progress p ON p.season_id=s.season_id AND p.user_id=u.id
            LEFT JOIN crown_display d ON d.user_id=u.id
            WHERE s.season_id=%s AND u.id IN (%s)
            """.formatted(season==0?"(SELECT active_season_id FROM community_season_clock WHERE id=1)":"?",
                String.join(",", Collections.nCopies(ids.size(),"?")));
        return db.query(query,(r,i)->{
            var state=r.getString("state_json");
            var extra=r.getString("extras");
            int version=r.getObject("ends_at")==null?CrownRules.CURRENT_VERSION:r.getInt("archived_rules_version");
            Reign reign=null;
            if(r.getObject("holder_id")!=null) {
                var holder=new Reign(r.getLong("holder_id"),CrownLedger.utc(r,"last_played_at"),r.getInt("defenses"));
                if(!holder.expiredAt(CrownLedger.utc(r,"as_of"),version)) reign=holder;
            }
            return new Record(r.getLong("id"),state==null?Progress.EMPTY:CrownLedger.JSON.readValue(state,Progress.class),
                new Wear(r.getString("season_id"),r.getBoolean("hide_crown"),r.getString("main_key"),
                    extra==null||extra.isEmpty()?List.of():List.of(extra.split(","))),reign,version);
        },params.toArray());
    }

    public Map<Long,Badge> badges(List<Long> ids) {
        var result=new HashMap<Long,Badge>();
        for(var row:rows(ids,0)) {
            var badge=row.badge();
            if(badge.king()||!badge.medals().isEmpty()) result.put(row.id(),badge);
        }
        return result;
    }

    private long lockSeason(String expected) {
        var season=db.queryForObject("SELECT active_season_id FROM community_season_clock WHERE id=1 FOR SHARE",Long.class);
        if(season==null || !season.toString().equals(expected) ||
            db.queryForList("SELECT season_id FROM crown_season WHERE season_id=? FOR UPDATE",Long.class,season).isEmpty())
            throw Problems.of(HttpStatus.CONFLICT,"赛季已变更，请刷新成就中心");
        return season;
    }

    @Transactional
    public void clearMain(long user, String expectedSeason) {
        lockSeason(expectedSeason);
        db.update("UPDATE crown_display SET main_key=NULL WHERE user_id=?",user);
    }

    @Transactional
    public void wear(long user,Wear form) {
        long season=lockSeason(form.season());
        var record=rows(List.of(user),season).getFirst();
        var tiers=record.progress().tiers();
        var extras=form.extras()==null?List.<String>of():form.extras();
        if((form.main()!=null && (!MAIN.contains(form.main())||tiers.get(form.main())==0)) ||
            extras.size()>3 || new HashSet<>(extras).size()!=extras.size() ||
            extras.stream().anyMatch(k->k==null||!OTHER.contains(k)||tiers.get(k)==0))
            throw Problems.of(HttpStatus.BAD_REQUEST,"只能佩戴本赛季已解锁的成就");
        db.update("""
            INSERT INTO crown_display(user_id,hide_crown,main_key,extras) VALUES(?,?,?,?) AS incoming
            ON DUPLICATE KEY UPDATE hide_crown=incoming.hide_crown,main_key=incoming.main_key,extras=incoming.extras
            """,user,form.hideCrown(),form.main(),String.join(",",extras));
    }

    public List<Map<String,Object>> seasons() {
        return db.queryForList("""
            SELECT CAST(c.id AS CHAR) id,c.name,c.ends_at IS NULL AS active FROM community_seasons c
            JOIN crown_season s ON c.id=s.season_id ORDER BY c.id DESC
            """);
    }

    @Transactional(readOnly=true,isolation=org.springframework.transaction.annotation.Isolation.REPEATABLE_READ)
    public Map<String,Object> hall(long user,long season,int page) {
        if(season<0||page<1||page>100000) throw Problems.of(HttpStatus.BAD_REQUEST,"赛季或页码不正确");
        var result=new HashMap<String,Object>();
        result.put("seasons",seasons());
        var records=rows(List.of(user),season);
        result.put("enabled",!records.isEmpty());
        if(records.isEmpty()) return result;
        var row=records.getFirst();
        long id=Long.parseLong(row.wear().season());
        var p=row.progress();
        var badge=row.badge();
        result.put("season",""+id);
        result.put("progress",p);
        var tiers=p.tiers();
        result.put("tiers",tiers);
        result.put("goals",CrownRules.GOALS);
        result.put("wear",new Wear(""+id,row.wear().hideCrown(),badge.main(),
            row.wear().extras().stream().filter(k->tiers.getOrDefault(k,0)>0).toList()));
        result.put("mine",row.king());
        result.put("badge",badge);
        result.put("inactivityHours",CrownRules.inactivity(row.version()).toHours());
        var reign=row.reign();
        if(reign==null) {
            var empty=new HashMap<String,Object>();
            empty.put("holder",null);
            empty.put("defenses",0);
            empty.put("since",null);
            empty.put("expires",null);
            result.put("reign",empty);
        } else {
            var info=db.queryForMap("""
                SELECT IF(d.hide_crown OR NOT prefs.is_visible OR u.status<>'active','匿名王者',u.display_name) AS holder,
                       DATE_FORMAT((SELECT MAX(occurred_at) FROM crown_change WHERE season_id=?
                           AND kind IN ('CLAIM','TRANSFER'))+INTERVAL 8 HOUR,'%m-%d %H:%i') AS since
                FROM app_users u LEFT JOIN crown_display d ON d.user_id=u.id
                LEFT JOIN player_achievement_presentation prefs ON prefs.user_id=u.id WHERE u.id=?
                """,id,reign.holder());
            info.put("defenses",reign.defenses());
            info.put("expires",LOCAL_TIME.format(reign.expiresAt(row.version())));
            result.put("reign",info);
        }
        var changes=db.queryForList("""
            SELECT x.kind,DATE_FORMAT(x.occurred_at+INTERVAL 8 HOUR,'%m-%d %H:%i') AS stamp,
              IF(d.hide_crown OR NOT prefs.is_visible OR u.status<>'active','匿名王者',u.display_name) AS name,x.defenses
            FROM crown_change x JOIN app_users u ON u.id=COALESCE(x.holder_id,x.previous_id)
            LEFT JOIN crown_display d ON d.user_id=u.id
            LEFT JOIN player_achievement_presentation prefs ON prefs.user_id=u.id WHERE x.season_id=?
            ORDER BY x.seq DESC,x.step DESC LIMIT 11 OFFSET ?
            """,id,(page-1)*10);
        result.put("changes",changes.stream().limit(10).toList());
        result.put("more",changes.size()>10);
        return result;
    }
}
