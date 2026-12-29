package cn.jiuguan.achievement;

import cn.jiuguan.achievement.CrownRules.*;
import cn.jiuguan.common.Problems;
import cn.jiuguan.mapper.PlayerAchievementMapper.Placement;
import java.time.*;
import java.util.*;
import java.sql.ResultSet;
import java.sql.SQLException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.*;
import tools.jackson.databind.json.JsonMapper;

@Service
@Transactional(propagation=Propagation.MANDATORY)
public class CrownLedger {
    private final JdbcTemplate db;
    static final JsonMapper JSON=JsonMapper.builder().build();

    public CrownLedger(JdbcTemplate db) { this.db=db; }

    public void startNext(Long prior,long next) {
        if (prior==null) return;
        db.update("UPDATE crown_season SET archived_rules_version=? WHERE season_id=?",CrownRules.CURRENT_VERSION,prior);
        db.update("""
            INSERT INTO crown_season(season_id) SELECT ? FROM crown_season WHERE season_id=?
            """,next,prior);
    }

    private record State(long seq,Reign reign) {}
    private State lock(long season) {
        return db.query("SELECT * FROM crown_season WHERE season_id=? FOR UPDATE",(r,i)->
            new State(r.getLong("last_seq"),r.getObject("holder_id")==null?null:
                new Reign(r.getLong("holder_id"),utc(r,"last_played_at"),r.getInt("defenses"))),season)
            .stream().findFirst().orElse(null);
    }
    static Instant utc(ResultSet r,String name) throws SQLException {
        return r.getObject(name,LocalDateTime.class).toInstant(ZoneOffset.UTC);
    }
    static LocalDateTime time(Instant at) { return LocalDateTime.ofInstant(at,ZoneOffset.UTC); }
    private Long clock() {
        return db.queryForObject("SELECT active_season_id FROM community_season_clock WHERE id=1 FOR SHARE",Long.class);
    }

    public void confirm(String kind,long id,List<Placement> players) {
        if (players.size()!=8) return;
        Map<Long,Integer> ranks=new TreeMap<>();
        for (var p:players) ranks.put(p.userId(),p.placement());
        if (ranks.size()!=8 || !new HashSet<>(ranks.values()).equals(Set.of(1,2,3,4,5,6,7,8))) return;
        Long season=clock();
        if (season==null) return;
        State state=lock(season);
        if (state==null || !db.queryForList("SELECT seq FROM crown_game WHERE source_kind=? AND source_id=? FOR SHARE",
                Long.class,kind,id).isEmpty()) return;
        Map<Long,Progress> progress=new HashMap<>();
        List<Object> params=new ArrayList<>();
        params.add(season);
        params.addAll(ranks.keySet());
        db.query("SELECT user_id,state_json FROM crown_progress WHERE season_id=? AND user_id IN (?,?,?,?,?,?,?,?) FOR UPDATE",
            r->{ progress.put(r.getLong(1),JSON.readValue(r.getString(2),Progress.class)); },params.toArray());
        long seq=state.seq()+1;
        Instant at=db.queryForObject("SELECT UTC_TIMESTAMP(6)",LocalDateTime.class).toInstant(ZoneOffset.UTC);
        db.update("INSERT INTO crown_game(season_id,seq,settled_at,source_kind,source_id,rules_version) VALUES(?,?,?,?,?,?)",
            season,seq,time(at),kind,id,CrownRules.CURRENT_VERSION);
        savePlaces(season,seq,1,ranks);
        var result=apply(season,seq,at,state.reign(),ranks,progress,CrownRules.CURRENT_VERSION);
        save(season,seq,result.reign(),result.updates());
    }

    private void savePlaces(long season,long seq,int revision,Map<Long,Integer> ranks) {
        db.batchUpdate("INSERT INTO crown_game_place(season_id,seq,revision,user_id,rank_no) VALUES(?,?,?,?,?)",
            ranks.entrySet().stream().map(e->new Object[]{season,seq,revision,e.getKey(),e.getValue()}).toList());
    }

    private Result apply(long season,long seq,Instant at,Reign prior,Map<Long,Integer> ranks,Map<Long,Progress> progress,int version) {
        var result=CrownRules.settle(at,prior,ranks,progress,version);
        String insert="INSERT INTO crown_change(season_id,seq,step,kind,previous_id,holder_id,occurred_at,defenses) VALUES(?,?,?,?,?,?,?,?)";
        if (result.lapsed()) db.update(insert,season,seq,0,"EXPIRE",prior.holder(),null,
                time(prior.expiresAt(version)),prior.defenses());
        if (result.change()!=Change.UNCHANGED)
            db.update(insert,season,seq,1,result.change().name(),prior==null||result.lapsed()?null:prior.holder(),
                result.reign().holder(),time(at),result.reign().defenses());
        return result;
    }

    private void save(long season,long seq,Reign reign,Map<Long,Progress> progress) {
        if (!progress.isEmpty()) db.batchUpdate("""
            INSERT INTO crown_progress(season_id,user_id,state_json) VALUES(?,?,?) AS incoming
            ON DUPLICATE KEY UPDATE state_json=incoming.state_json
            """,progress.entrySet().stream().map(e->new Object[]{season,e.getKey(),JSON.writeValueAsString(e.getValue())}).toList());
        db.update("UPDATE crown_season SET last_seq=?,holder_id=?,last_played_at=?,defenses=? WHERE season_id=?",
            seq,reign==null?null:reign.holder(),reign==null?null:time(reign.lastPlayed()),reign==null?0:reign.defenses(),season);
    }

    private record Game(long seq,int revision,Instant at,int version,Map<Long,Integer> ranks) {}
    // Only rare corrections / account merges rebuild a season. Never read mutable business rows here.
    private List<Game> games(long season) {
        Map<Long,Game> list=new LinkedHashMap<>();
        db.query("""
            SELECT g.seq,g.revision,g.settled_at,g.rules_version,p.user_id,p.rank_no
            FROM crown_game g JOIN crown_game_place p USING(season_id,seq,revision)
            WHERE g.season_id=? AND NOT g.voided ORDER BY g.seq,p.user_id FOR SHARE
            """,r->{
                long seq=r.getLong("seq");
                if(!list.containsKey(seq)) list.put(seq,new Game(seq,r.getInt("revision"),utc(r,"settled_at"),
                    r.getInt("rules_version"),new TreeMap<>()));
                list.get(seq).ranks().put(r.getLong("user_id"),r.getInt("rank_no"));
            },season);
        return List.copyOf(list.values());
    }
    private void replay(long season,State state,List<Game> games) {
        db.update("DELETE FROM crown_progress WHERE season_id=?",season);
        db.update("DELETE FROM crown_change WHERE season_id=?",season);
        Map<Long,Progress> progress=new HashMap<>();
        Reign reign=null;
        for(var game:games) {
            var result=apply(season,game.seq(),game.at(),reign,game.ranks(),progress,game.version());
            progress.putAll(result.updates());
            reign=result.reign();
        }
        save(season,state.seq(),reign,progress);
    }
    private void revise(long season,Game g) {
        savePlaces(season,g.seq(),g.revision()+1,g.ranks());
        if(db.update("UPDATE crown_game SET revision=revision+1 WHERE season_id=? AND seq=? AND revision=?",
            season,g.seq(),g.revision())!=1) throw Problems.of(HttpStatus.CONFLICT,"本局已更新");
    }
    public void swap(String kind,long id,long a,long b) {
        clock();
        var matches=db.query("SELECT season_id,seq FROM crown_game WHERE source_kind=? AND source_id=? AND NOT voided",
            (r,i)->new long[]{r.getLong(1),r.getLong(2)},kind,id);
        if(matches.isEmpty()) return;
        long season=matches.getFirst()[0];
        var state=lock(season);
        var games=games(season);
        var g=games.stream().filter(x->x.seq()==matches.getFirst()[1]).findFirst().orElseThrow();
        var ranks=g.ranks();
        if(!ranks.containsKey(a)||!ranks.containsKey(b)) throw Problems.of(HttpStatus.CONFLICT,"成绩与王冠快照不一致");
        ranks.put(a,ranks.put(b,ranks.get(a)));
        revise(season,g);
        replay(season,state,games);
    }
    public void merge(long source,long target) {
        clock();
        for(long season:db.queryForList("SELECT DISTINCT season_id FROM crown_game_place WHERE user_id=? ORDER BY season_id",Long.class,source)) {
            var state=lock(season);
            var games=games(season);
            for(var g:games) {
                if(!g.ranks().containsKey(source)) continue;
                if(g.ranks().containsKey(target)) throw Problems.of(HttpStatus.CONFLICT,"两个账号参与同一王冠对局，需人工核对");
                g.ranks().put(target,g.ranks().remove(source));
                revise(season,g);
            }
            replay(season,state,games);
        }
    }
}
