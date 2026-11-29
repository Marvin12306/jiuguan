package cn.jiuguan;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/events/{id}/scores")
class EventScores {
    private final JdbcClient db;
    private final Accounts accounts;
    private final EventDraws draws;
    private final EventRewards rewards;
    EventScores(JdbcClient db, Accounts accounts, EventDraws draws, EventRewards rewards) {
        this.db=db;
        this.accounts=accounts;
        this.draws=draws;
        this.rewards=rewards;
    }

    record Report(@NotNull @Min(1) @Max(8) Integer rank) {}
    record Seat(String id,String name,Integer rank,boolean editable,boolean mine,List<Integer> occupiedRanks) {}
    private record RankClaim(String seatId,int rank) {}
    record Desk(String id,int number,int nextGame,boolean complete,boolean open,boolean myTable,List<Seat> seats) {}
    record Result(String name,int rank,int points) {}
    record GameResult(int game,int rank,int points) {}
    record TableStanding(int place,String name,int points,List<GameResult> games,Boolean advanced) {}
    record TableHistory(int stage,int table,int advanceCount,List<TableStanding> standings) {}
    record Scoreboard(int stageNo,Integer gameLimit,Integer pointsThreshold,boolean organizer,List<Desk> desks,List<Result> results,List<TableHistory> history) {}
    private record Event(long organizer,String state,boolean started) {}
    private record Stage(long id,long version,int number,Integer limit,Integer threshold,String status) {}
    private record Standing(long registration,String snapshot,int points,List<Integer> ranks,int last,List<GameResult> games) {}

    @GetMapping
    @Transactional(readOnly=true)
    Scoreboard view(@PathVariable long id,@RequestHeader(value="Authorization",required=false) String auth) {
        var event=event(id,false);
        long actor=auth==null?0:accounts.requirePlayer(auth).id();
        boolean organizer=actor==event.organizer();
        var stage=stage(id);
        List<Desk> desks=stage.isEmpty()?List.of():tables(stage.get().id()).stream().map(table->{
            long desk=table[0];
            int next=nextGame(desk);
            boolean complete=!readyForGame(stage.get(),desk,next);
            boolean editing=event.started()&&List.of("drawn","running").contains(event.state())&&!complete;
            var claims=db.sql("""
                SELECT gr.seat_id,gr.`rank` FROM event_game_results gr JOIN event_games g ON g.id=gr.game_id
                JOIN event_table_seats s ON s.id=gr.seat_id WHERE g.table_id=? AND g.game_no=? AND g.status='open'
                  AND s.vacated_at IS NULL AND gr.`rank` IS NOT NULL
                """).params(desk,next).query((rs,row)->new RankClaim(rs.getString(1),rs.getInt(2))).list();
            boolean atTable=actor!=0 && db.sql("""
                SELECT EXISTS(SELECT 1 FROM event_table_seats s JOIN event_registrations r ON r.id=s.registration_id
                    WHERE s.table_id=? AND s.vacated_at IS NULL AND r.user_id=?)
                """).params(desk,actor).query(Boolean.class).single();
            var seats=db.sql("""
                SELECT s.id,u.display_name,r.user_id,gr.`rank`
                FROM event_table_seats s JOIN event_registrations r ON r.id=s.registration_id JOIN app_users u ON u.id=r.user_id
                LEFT JOIN event_games g ON g.table_id=s.table_id AND g.game_no=? AND g.status='open'
                LEFT JOIN event_game_results gr ON gr.game_id=g.id AND gr.seat_id=s.id
                WHERE s.table_id=? AND s.vacated_at IS NULL ORDER BY s.seat_no
                """).params(next,desk).query((rs,row)->{
                boolean canEdit=organizer||rs.getLong(3)==actor;
                String seat=rs.getString(1);
                var occupied=editing&&canEdit?claims.stream().filter(claim->!claim.seatId().equals(seat))
                    .map(RankClaim::rank).distinct().toList():List.<Integer>of();
                return new Seat(seat,rs.getString(2),organizer||atTable?rs.getObject(4,Integer.class):null,editing&&canEdit,rs.getLong(3)==actor,occupied);
            }).list();
            return new Desk(Long.toString(desk),(int)table[1],next,complete,editing,atTable,seats);
        }).toList();
        var results=db.sql("""
            SELECT u.display_name,f.final_rank,f.points FROM event_final_results f
            JOIN event_registrations r ON r.id=f.registration_id JOIN app_users u ON u.id=r.user_id
            WHERE f.event_id=? AND f.result_revision=(SELECT MAX(result_revision) FROM event_final_results WHERE event_id=?)
              AND f.final_rank IS NOT NULL ORDER BY f.final_rank
            """).params(id,id).query((rs,row)->new Result(rs.getString(1),rs.getInt(2),rs.getInt(3))).list();
        return new Scoreboard(stage.map(Stage::number).orElse(0),stage.map(Stage::limit).orElse(null),stage.map(Stage::threshold).orElse(null),organizer,desks,results,history(id));
    }

    private List<TableHistory> history(long eventId) {
        record Table(long id,int stage,int number,int advanceCount,boolean settled) {}
        var tables=db.sql("""
            SELECT t.id,s.stage_no,t.table_no,t.advance_count,s.status
            FROM event_tables t JOIN event_draws d ON d.id=t.draw_id
            JOIN event_stages s ON s.id=d.stage_id
            WHERE s.event_id=? AND d.status='published' AND EXISTS (
                SELECT 1 FROM event_games g WHERE g.table_id=t.id AND g.status='confirmed')
            ORDER BY s.stage_no DESC,t.table_no
            """).param(eventId).query((rs,row)->new Table(rs.getLong(1),rs.getInt(2),rs.getInt(3),
                rs.getInt(4),"completed".equals(rs.getString(5)))).list();
        return tables.stream().map(table->{
            var rows=new ArrayList<TableStanding>();
            for(var standing:standings(table.id())) {
                int place=rows.size()+1;
                Boolean advanced=table.settled()&&table.advanceCount()>0?place<=table.advanceCount():null;
                rows.add(new TableStanding(place,standing.snapshot(),standing.points(),standing.games(),advanced));
            }
            return new TableHistory(table.stage(),table.number(),table.advanceCount(),rows);
        }).toList();
    }

    @PutMapping("/desks/{desk}/games/{number}/seats/{seat}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    void report(@PathVariable long id,@PathVariable long desk,@PathVariable int number,@PathVariable long seat,
                @RequestBody @Valid Report input,@RequestHeader(value="Authorization",required=false) String auth) {
        long actor=accounts.requireGameId(auth).id();
        Event event=event(id,true);
        Stage stage=checkCurrent(id,desk,number,event);
        long player=db.sql("""
            SELECT r.user_id FROM event_table_seats s JOIN event_registrations r ON r.id=s.registration_id
            WHERE s.id=? AND s.table_id=? AND s.vacated_at IS NULL
            """).params(seat,desk).query(Long.class).optional().orElseThrow(()->problem(HttpStatus.NOT_FOUND,"桌位不存在"));
        if(actor!=player&&actor!=event.organizer()) throw problem(HttpStatus.FORBIDDEN,"只能登记自己的成绩");
        long game=db.sql("SELECT id FROM event_games WHERE table_id=? AND game_no=? AND status='open'")
            .params(desk,number).query(Long.class).optional().orElseGet(()->Ids.insert(
                db.sql("INSERT INTO event_games(table_id,game_no) VALUES (?,?)").params(desk,number)));
        boolean occupied=db.sql("""
            SELECT EXISTS(SELECT 1 FROM event_game_results gr JOIN event_table_seats s ON s.id=gr.seat_id
                WHERE gr.game_id=? AND gr.`rank`=? AND gr.seat_id<>? AND s.vacated_at IS NULL)
            """).params(game,input.rank(),seat).query(Boolean.class).single();
        if(occupied) throw problem(HttpStatus.CONFLICT,"该名次已被其他玩家登记，请刷新后选择空余名次");
        db.sql("""
            INSERT INTO audit_events(event_id,actor_id,action,object_type,object_key,before_data,after_data)
            VALUES (?,?,'event.score_reported','event_game',?,
                (SELECT JSON_OBJECT('rank',`rank`) FROM event_game_results WHERE game_id=? AND seat_id=?),
                JSON_OBJECT('rank',?))
            """).params(id,actor,game+":"+seat,game,seat,input.rank()).update();
        db.sql("""
            INSERT INTO event_game_results(game_id,table_id,seat_id,state,`rank`,reported_by,reported_at)
            VALUES (?,?,?,'submitted',?,?,UTC_TIMESTAMP(6)) AS incoming
            ON DUPLICATE KEY UPDATE `rank`=incoming.`rank`,reported_by=incoming.reported_by,reported_at=incoming.reported_at
            """).params(game,desk,seat,input.rank(),actor).update();
        db.sql("UPDATE events SET status='running' WHERE id=? AND status='drawn'").param(id).update();
        db.sql("UPDATE event_stages SET status='running' WHERE id=? AND status='drawn'").param(stage.id()).update();
    }

    @PostMapping("/desks/{desk}/games/{number}/confirm")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    void confirm(@PathVariable long id,@PathVariable long desk,@PathVariable int number,
                 @RequestHeader(value="Authorization",required=false) String auth) {
        long actor=accounts.requireGameId(auth).id();
        Event event=event(id,true);
        if(actor!=event.organizer()) throw problem(HttpStatus.FORBIDDEN,"仅主办方可确认");
        Stage stage=checkCurrent(id,desk,number,event);
        long game=db.sql("SELECT id FROM event_games WHERE table_id=? AND game_no=? AND status='open'").params(desk,number)
            .query(Long.class).optional().orElseThrow(()->problem(HttpStatus.CONFLICT,"本局尚未报分"));
        boolean complete=db.sql("""
            SELECT COUNT(*)>0 AND COUNT(*)=COUNT(gr.`rank`) AND COUNT(*)=COUNT(DISTINCT gr.`rank`)
            FROM event_table_seats s LEFT JOIN event_game_results gr ON gr.seat_id=s.id AND gr.game_id=?
            WHERE s.table_id=? AND s.vacated_at IS NULL
            """).params(game,desk).query(Boolean.class).single();
        if(!complete) throw problem(HttpStatus.CONFLICT,"全员名次齐全且没有重复后才能确认");
        db.sql("UPDATE event_game_results SET state='confirmed' WHERE game_id=?").param(game).update();
        db.sql("UPDATE event_games SET status='confirmed',confirmed_by=?,confirmed_at=UTC_TIMESTAMP(6) WHERE id=?")
            .params(actor,game).update();
        db.sql("INSERT INTO audit_events(event_id,actor_id,action,object_type,object_key) VALUES (?,?,'event.game_confirmed','event_game',?)")
            .params(id,actor,Long.toString(game)).update();
        var tables=tables(stage.id());
        if (tables.stream().anyMatch(t->readyForGame(stage,t[0],nextGame(t[0])))) return;
        settle(id,actor,stage,tables);
    }

    private void settle(long event,long actor,Stage stage,List<long[]> tables) {
        var advancing=new ArrayList<EventDraws.Entry>();
        for (long[] table:tables) {
            List<Standing> scores=standings(table[0]);
            for(int i=0;i<scores.size();i++) {
                Standing s=scores.get(i);
                boolean advanced=i<table[2];
                if(advanced) advancing.add(new EventDraws.Entry(s.registration(),s.snapshot()));
                db.sql("""
                    INSERT INTO event_stage_standings(event_id,stage_id,registration_id,score_revision,table_place,
                    stage_points,ordered_ranks,last_game_rank,tie_break_note,advanced) VALUES (?,?,?,1,?,?,?,?,?,?)
                    """).params(event,stage.id(),s.registration(),i+1,s.points(),s.ranks().toString(),s.last(),"总分 → 各局最佳名次 → 最后一局",advanced).update();
                if(table[2]==0) {
                    db.sql("""
                        INSERT INTO event_final_results(event_id,registration_id,result_revision,final_rank,points,outcome,confirmed_by)
                        VALUES (?,?,1,?,?,'ranked',?)
                        """).params(event,s.registration(),i+1,s.points(),actor).update();
                }
            }
        }
        db.sql("UPDATE event_stages SET status='completed' WHERE id=?").param(stage.id()).update();
        if(advancing.isEmpty()) {
            rewards.createPayouts(event);
            db.sql("UPDATE events SET status='results_public' WHERE id=?").param(event).update();
        }
        else draws.drawNext(event,stage.version(),stage.number()+1,advancing);
    }

    private List<Standing> standings(long desk) {
        record GameRank(long registration,String snapshot,int game,int rank,int points) {}
        var byPlayer=new LinkedHashMap<Long,List<GameRank>>();
        db.sql("""
            SELECT s.registration_id,e.game_id_snapshot,g.game_no,r.`rank`,r.points FROM event_game_results r
            JOIN event_games g ON g.id=r.game_id JOIN event_table_seats s ON s.id=r.seat_id
            JOIN event_draw_entries e ON e.draw_id=s.draw_id AND e.registration_id=s.registration_id
            WHERE g.table_id=? AND g.status='confirmed' AND r.state='confirmed' ORDER BY g.game_no
            """).param(desk).query((rs,row)->new GameRank(rs.getLong(1),rs.getString(2),rs.getInt(3),rs.getInt(4),rs.getInt(5))).list()
            .forEach(r->byPlayer.computeIfAbsent(r.registration(),k->new ArrayList<>()).add(r));
        return byPlayer.values().stream().map(results->new Standing(results.getFirst().registration(),results.getFirst().snapshot(),
            results.stream().mapToInt(GameRank::points).sum(),results.stream().map(GameRank::rank).sorted().toList(),results.getLast().rank(),
            results.stream().map(game->new GameResult(game.game(),game.rank(),game.points())).toList()))
            .sorted(Comparator.comparingInt(Standing::points).reversed()
                .thenComparing(Standing::ranks,EventScores::compareRanks).thenComparingInt(Standing::last)).toList();
    }

    private Stage checkCurrent(long event,long desk,int number,Event state) {
        if(!state.started() || !List.of("drawn","running").contains(state.state()))
            throw problem(HttpStatus.CONFLICT,"当前赛事不能报分");
        Stage current=stage(event).orElseThrow(()->problem(HttpStatus.CONFLICT,"赛事尚未分桌"));
        if(tables(current.id()).stream().noneMatch(table->table[0]==desk)||nextGame(desk)!=number||!readyForGame(current,desk,number))
            throw problem(HttpStatus.CONFLICT,"该桌局已结束或已推进");
        return current;
    }

    private boolean readyForGame(Stage stage,long desk,int number) {
        return !stage.status().equals("completed") && (stage.limit()!=null ? number<=stage.limit()
            : standings(desk).stream().noneMatch(s->s.points()>=stage.threshold()));
    }

    private Event event(long id,boolean lock) {
        return db.sql("SELECT organizer_id,status,starts_at<=UTC_TIMESTAMP(6) FROM events WHERE id=?"+(lock?" FOR UPDATE":""))
            .param(id).query((rs,row)->new Event(rs.getLong(1),rs.getString(2),rs.getBoolean(3))).optional()
            .orElseThrow(()->problem(HttpStatus.NOT_FOUND,"赛事不存在"));
    }
    private Optional<Stage> stage(long id) {
        return db.sql("""
            SELECT id,rule_version_id,stage_no,game_limit,points_threshold,status
            FROM event_stages WHERE event_id=? ORDER BY stage_no DESC LIMIT 1
            """).param(id).query((rs,row)->new Stage(rs.getLong(1),rs.getLong(2),rs.getInt(3),
                rs.getObject(4,Integer.class),rs.getObject(5,Integer.class),rs.getString(6))).optional();
    }
    private List<long[]> tables(long stage) {
        return db.sql("""
            SELECT t.id,t.table_no,t.advance_count FROM event_tables t JOIN event_draws d ON d.id=t.draw_id
            WHERE d.stage_id=? AND d.status='published' ORDER BY t.table_no
            """).param(stage).query((rs,row)->new long[]{rs.getLong(1),rs.getInt(2),rs.getInt(3)}).list();
    }
    private int nextGame(long desk) {
        return db.sql("SELECT COALESCE(MAX(game_no),0)+1 FROM event_games WHERE table_id=? AND status='confirmed'")
            .param(desk).query(Integer.class).single();
    }
    private static int compareRanks(List<Integer> a,List<Integer> b) {
        return Arrays.compare(a.stream().mapToInt(Integer::intValue).toArray(),b.stream().mapToInt(Integer::intValue).toArray());
    }
    private static ResponseStatusException problem(HttpStatus status,String message) {
        return new ResponseStatusException(status,message);
    }
}
