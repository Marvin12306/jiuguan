package cn.jiuguan;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.RowCallbackHandler;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/events/{id}/scores")
public class EventScores {
    private final JdbcClient db;
    private final Accounts accounts;
    private final EventDraws draws;
    private final EventRewards rewards;
    private final EventScoreSocket socket;
    EventScores(JdbcClient db, Accounts accounts, EventDraws draws, EventRewards rewards, EventScoreSocket socket) {
        this.db=db;
        this.accounts=accounts;
        this.draws=draws;
        this.rewards=rewards;
        this.socket=socket;
    }

    record Report(@NotNull @Min(1) @Max(8) Integer rank) {}
    record Seat(String id,String name,String playerId,Integer rank,boolean editable,boolean mine,boolean onCheck,List<Integer> occupiedRanks,String teamName,boolean captain) {}
    static final String CAPTAIN_SEAT = """
        s.seat_no=(SELECT MIN(active_seat.seat_no) FROM event_table_seats active_seat
                   WHERE active_seat.table_id=s.table_id AND active_seat.vacated_at IS NULL)
        """;
    private record RankClaim(String seatId,int rank) {}
    record Desk(String id,int number,int nextGame,boolean complete,boolean open,boolean myTable,boolean canReplace,boolean canConfirm,List<Seat> seats) {}
    record Result(String name,int rank,int points,String playerId) {}
    record GameResult(int game,int rank,int points) {}
    record TableStanding(int place,String name,int points,List<GameResult> games,Boolean advanced) {}
    record TableHistory(int stage,int table,int advanceCount,List<TableStanding> standings) {}
    record Scoreboard(int stageNo,Integer gameLimit,Integer pointsThreshold,Integer checkThreshold,boolean organizer,List<Desk> desks,List<Result> results,List<TableHistory> history) {}
    private record Event(long organizer,String state,boolean started) {}
    private record Stage(long id,long version,int number,Integer limit,Integer threshold,Integer checkThreshold,String status) {}
    private record Standing(long registration,String snapshot,int points,List<Integer> ranks,int last,List<GameResult> games) {}

    @GetMapping
    @Transactional(readOnly=true)
    Scoreboard view(@PathVariable long id,@RequestHeader(value="Authorization",required=false) String auth) {
        var event=event(id,false);
        long actor=auth==null?0:accounts.requirePlayer(auth).id();
        boolean organizer=accounts.canManageEvent(actor,event.organizer());
        var stage=stage(id);
        boolean roundReplacement=stage.isPresent()&&(stage.get().number()==1||!teamAdvancement(id));
        List<Desk> desks=List.of();
        if (stage.isPresent()) {
            Stage current=stage.get();
            // 详情页是前端高频轮询的接口，这里把「每桌一查」改成整场批量预取，避免 N+1。
            List<long[]> tableRows=tables(current.id());
            List<Long> deskIds=tableRows.stream().map(row->row[0]).toList();
            var nextGames=nextGames(deskIds);
            var standingsByDesk=standingsByTable(deskIds);
            var myDesks=actor==0?Set.<Long>of():desksWithPlayer(deskIds,actor);
            var claimsByDesk=rankClaims(deskIds);
            var seatsByDesk=seats(deskIds);
            desks=tableRows.stream().map(table->{
                long desk=table[0];
                int next=nextGames.getOrDefault(desk,1);
                List<Standing> scores=standingsByDesk.getOrDefault(desk,List.of());
                boolean complete=!readyForGame(current,next,scores);
                boolean editing=event.started()&&List.of("drawn","running").contains(event.state())&&!complete;
                var claims=claimsByDesk.getOrDefault(desk,List.of());
                boolean atTable=myDesks.contains(desk);
                Integer threshold=current.checkThreshold();
                var onCheck=threshold==null?Set.<Long>of():scores.stream()
                    .filter(row->row.points()>=threshold).map(Standing::registration).collect(java.util.stream.Collectors.toSet());
                var seats=seatsByDesk.getOrDefault(desk,List.of()).stream().map(raw->{
                    boolean canEdit=organizer||raw.userId()==actor;
                    var occupied=editing&&canEdit?claims.stream().filter(claim->!claim.seatId().equals(raw.seatId()))
                        .map(RankClaim::rank).distinct().toList():List.<Integer>of();
                    return new Seat(raw.seatId(),raw.name(),Long.toString(raw.userId()),
                        organizer||atTable?raw.rank():null,editing&&canEdit,raw.userId()==actor,
                        onCheck.contains(raw.registration()),occupied,raw.teamName(),raw.captain());
                }).toList();
                boolean canReplace=organizer&&List.of("drawn","running").contains(event.state())&&!complete
                    &&roundReplacement&&!hasStartedReporting(desk);
                return new Desk(Long.toString(desk),(int)table[1],next,complete,editing,atTable,canReplace,editing&&(organizer||seats.stream().anyMatch(seat->seat.mine()&&seat.captain())),seats);
            }).toList();
        }
        var results=db.sql("""
            SELECT u.display_name,f.final_rank,f.points,r.user_id FROM event_final_results f
            JOIN event_registrations r ON r.id=f.registration_id JOIN app_users u ON u.id=r.user_id
            WHERE f.event_id=? AND f.result_revision=(SELECT MAX(result_revision) FROM event_final_results WHERE event_id=?)
              AND f.final_rank IS NOT NULL ORDER BY f.final_rank
            """).params(id,id).query((rs,row)->new Result(rs.getString(1),rs.getInt(2),rs.getInt(3),rs.getString(4))).list();
        return new Scoreboard(stage.map(Stage::number).orElse(0),stage.map(Stage::limit).orElse(null),stage.map(Stage::threshold).orElse(null),stage.map(Stage::checkThreshold).orElse(null),organizer,desks,results,history(id));
    }

    public Optional<Set<Long>> settledTableQualifiers(long desk,int quota,Integer gameLimit) {
        return settledTableQualifiers(quota,gameLimit,nextGame(desk),standings(desk));
    }

    private Optional<Set<Long>> settledTableQualifiers(int quota,Integer gameLimit,int next,List<Standing> scores) {
        if (quota<=0 || gameLimit==null || next<=gameLimit) return Optional.empty();
        return Optional.of(Set.copyOf(scores.stream().limit(quota).map(Standing::registration).toList()));
    }

    private List<TableHistory> history(long eventId) {
        record Table(long id,int stage,int number,int advanceCount,boolean settled,Integer checkThreshold,long stageId,Integer gameLimit,boolean team) {}
        var tables=db.sql("""
            SELECT t.id,s.stage_no,t.table_no,t.advance_count,s.status,
                   CASE WHEN s.kind='final' THEN JSON_VALUE(v.rules,'$.checkThreshold' RETURNING UNSIGNED) END,s.id,s.game_limit,e.advance_by_team_score
            FROM event_tables t JOIN event_draws d ON d.id=t.draw_id
            JOIN event_stages s ON s.id=d.stage_id JOIN event_rule_versions v ON v.id=s.rule_version_id
            JOIN events e ON e.id=s.event_id
            WHERE s.event_id=? AND d.status='published' AND EXISTS (
                SELECT 1 FROM event_games g WHERE g.table_id=t.id AND g.status='confirmed')
            ORDER BY s.stage_no DESC,t.table_no
            """).param(eventId).query((rs,row)->new Table(rs.getLong(1),rs.getInt(2),rs.getInt(3),
                rs.getInt(4),"completed".equals(rs.getString(5)),rs.getObject(6,Integer.class),rs.getLong(7),
                rs.getObject(8,Integer.class),rs.getBoolean(9))).list();
        if (tables.isEmpty()) return List.of();
        // 历史页要按桌逐个算 standings，同样改成整场一次取回。
        List<Long> deskIds=tables.stream().map(Table::id).toList();
        var standingsByTable=standingsByTable(deskIds);
        var nextGames=nextGames(deskIds);
        return tables.stream().map(table->{
            var rows=new ArrayList<TableStanding>();
            Optional<Set<Long>> qualified=table.settled()&&table.advanceCount()>0?Optional.of(Set.copyOf(db.sql("""
                SELECT registration_id FROM event_stage_standings WHERE stage_id=? AND score_revision=1 AND advanced
                """).param(table.stageId()).query(Long.class).list())):table.team()?Optional.empty():
                settledTableQualifiers(table.advanceCount(),table.gameLimit(),
                    nextGames.getOrDefault(table.id(),1),standingsByTable.getOrDefault(table.id(),List.of()));
            for(var standing:finalOrder(standingsByTable.getOrDefault(table.id(),List.of()),table.settled()?table.checkThreshold():null)) {
                int place=rows.size()+1;
                Boolean advanced=qualified.map(ids->ids.contains(standing.registration())).orElse(null);
                rows.add(new TableStanding(place,standing.snapshot(),standing.points(),standing.games(),advanced));
            }
            return new TableHistory(table.stage(),table.number(),table.advanceCount(),rows);
        }).toList();
    }

    record Replacement(String withdrawnName,String replacementName,int seatNumber) {}
    private record VacantSeat(long draw,int number,long registration,String name) {}

    @PostMapping("/desks/{desk}/seats/{seat}/replace")
    @Transactional
    Replacement replaceAbsent(@PathVariable long id,@PathVariable long desk,@PathVariable long seat,
                              @RequestHeader(value="Authorization",required=false) String auth) {
        long actor=accounts.requirePlayer(auth).id();
        var event=event(id,true);
        if(!accounts.canManageEvent(actor,event.organizer())) throw problem(HttpStatus.FORBIDDEN,"仅主办方或协办管理员可判定弃权和补位");
        return vacateSeat(id,desk,seat,actor,event,false);
    }

    public void withdrawFromDraw(long id,long actor) {
        var state=event(id,true);
        record Assignment(long desk,long seat) {}
        var assignment=db.sql("""
            SELECT t.id,s.id FROM event_stages st JOIN event_draws d ON d.stage_id=st.id AND d.status='published'
            JOIN event_tables t ON t.draw_id=d.id JOIN event_table_seats s ON s.table_id=t.id
            JOIN event_registrations r ON r.id=s.registration_id
            WHERE st.event_id=? AND st.stage_no=(SELECT MAX(stage_no) FROM event_stages WHERE event_id=st.event_id) AND r.user_id=? AND s.vacated_at IS NULL
            """).params(id,actor).query((rs,row)->new Assignment(rs.getLong(1),rs.getLong(2)))
            .optional().orElseThrow(()->problem(HttpStatus.CONFLICT,"未找到当前轮可弃权的桌位"));
        vacateSeat(id,assignment.desk(),assignment.seat(),actor,state,true);
    }

    private Replacement vacateSeat(long id,long desk,long seat,long actor,Event event,boolean self) {
        Stage current=checkCurrent(id,desk,1,event,false);
        if(hasStartedReporting(desk))
            throw problem(HttpStatus.CONFLICT,"只允许在本桌开始报分前弃权或补位");
        boolean afterAdvancement=current.number()>1;
        if(afterAdvancement && teamAdvancement(id))
            throw problem(HttpStatus.CONFLICT,"按团队总分晋级的赛制需要整队递补");
        var absent=db.sql("""
            SELECT s.draw_id,s.seat_no,s.registration_id,u.display_name
            FROM event_table_seats s JOIN event_registrations r ON r.id=s.registration_id
            JOIN app_users u ON u.id=r.user_id
            WHERE s.id=? AND s.table_id=? AND s.vacated_at IS NULL AND r.status='confirmed'
            """).params(seat,desk).query((rs,row)->new VacantSeat(rs.getLong(1),rs.getInt(2),rs.getLong(3),rs.getString(4)))
            .optional().orElseThrow(()->problem(HttpStatus.CONFLICT,"该桌位已变更，请刷新后重试"));
        var qualifier=afterAdvancement?nextQualifier(id,current.number()-1,absent):null;
        var candidate=qualifier!=null?qualifier:db.sql("""
            SELECT r.id,u.game_id,u.display_name FROM event_registrations r JOIN app_users u ON u.id=r.user_id
            WHERE r.event_id=? AND r.status='waitlisted' AND u.status='active' AND u.game_id IS NOT NULL
            ORDER BY r.applied_at,r.id LIMIT 1 FOR UPDATE
            """).param(id).query((rs,row)->new Candidate(rs.getLong(1),rs.getString(2),rs.getString(3)))
            .optional().orElse(null);
        if (candidate==null) {
            if (afterAdvancement) throw problem(HttpStatus.CONFLICT,"暂无符合条件的晋级递补或候补选手，桌位未变更");
            if (event.started()) throw problem(HttpStatus.CONFLICT,"暂无有效候补，未执行弃权补位");
            boolean canVacate=db.sql("""
                SELECT e.team_mode='individual' AND t.expected_players>GREATEST(2,t.advance_count+1)
                FROM events e JOIN event_tables t ON t.id=? WHERE e.id=?
                """).params(desk,id).query(Boolean.class).single();
            if (!canVacate) throw problem(HttpStatus.CONFLICT,"当前赛制需要候补补位才能移除该选手");
        }
        db.sql("UPDATE event_table_seats SET vacated_at=UTC_TIMESTAMP(6) WHERE id=?").param(seat).update();
        db.sql("UPDATE event_registrations SET status='removed' WHERE id=?").param(absent.registration()).update();
        socket.changedAfterCommit(id);
        if (candidate==null) {
            db.sql("UPDATE event_tables SET expected_players=expected_players-1 WHERE id=?").param(desk).update();
            db.sql("""
                INSERT INTO audit_events(actor_id,event_id,action,object_type,object_key,reason,before_data)
                VALUES (?,?,'event.absent_removed','event',?,?,
                        JSON_OBJECT('registrationId',?,'seatNumber',?,'tableId',?))
                """).params(actor,id,Long.toString(id),self?"选手自行弃权":"开赛前确认无法参赛",absent.registration(),absent.number(),desk).update();
            return new Replacement(absent.name(),null,absent.number());
        }
        if (qualifier==null) db.sql("""
            UPDATE event_registrations candidate JOIN event_registrations absent ON absent.id=?
            SET candidate.status='confirmed',candidate.confirmed_at=UTC_TIMESTAMP(6),candidate.team_id=absent.team_id
            WHERE candidate.id=?
            """).params(absent.registration(),candidate.id()).update();
        db.sql("""
            INSERT INTO event_draw_entries(draw_id,event_id,registration_id,game_id_snapshot,source)
            VALUES (?,?,?,?,'replacement')
            """).params(absent.draw(),id,candidate.id(),candidate.gameId()).update();
        db.sql("""
            INSERT INTO event_table_seats(draw_id,table_id,seat_no,registration_id) VALUES (?,?,?,?)
            """).params(absent.draw(),desk,absent.number(),candidate.id()).update();
        db.sql("""
            INSERT INTO audit_events(actor_id,event_id,action,object_type,object_key,reason,before_data,after_data)
            VALUES (?,?,'event.absent_replaced','event',?,?,
              JSON_OBJECT('registrationId',?,'seatNumber',?,'tableId',?),JSON_OBJECT('registrationId',?,'seatNumber',?))
            """).params(actor,id,Long.toString(id),self?"选手自行弃权":"选手未就位",absent.registration(),absent.number(),desk,candidate.id(),absent.number()).update();
        return new Replacement(absent.name(),candidate.name(),absent.number());
    }

    private record Candidate(long id,String gameId,String name) {}

    private boolean teamAdvancement(long event) {
        return db.sql("SELECT advance_by_team_score FROM events WHERE id=?").param(event).query(Boolean.class).single();
    }

    private Candidate nextQualifier(long event,int priorRound,VacantSeat absent) {
        return db.sql("""
            SELECT r.id,u.game_id,u.display_name
            FROM event_stages st JOIN event_draws d ON d.stage_id=st.id AND d.status='published'
            JOIN event_tables t ON t.draw_id=d.id
            JOIN event_table_seats origin ON origin.table_id=t.id AND origin.registration_id=? AND origin.vacated_at IS NULL
            JOIN event_table_seats seat ON seat.table_id=t.id AND seat.vacated_at IS NULL
            JOIN event_stage_standings q ON q.stage_id=st.id AND q.registration_id=seat.registration_id AND q.score_revision=1
            JOIN event_registrations r ON r.id=q.registration_id AND r.status='confirmed'
            JOIN app_users u ON u.id=r.user_id AND u.status='active' AND u.game_id IS NOT NULL
            WHERE st.event_id=? AND st.stage_no=? AND st.status='completed' AND NOT q.advanced
              AND NOT EXISTS (SELECT 1 FROM event_draw_entries used WHERE used.draw_id=? AND used.registration_id=r.id)
            ORDER BY q.table_place,r.id LIMIT 1
            """).params(absent.registration(),event,priorRound,absent.draw())
            .query((rs,row)->new Candidate(rs.getLong(1),rs.getString(2),rs.getString(3))).optional().orElse(null);
    }

    private boolean hasStartedReporting(long desk) {
        return db.sql("SELECT EXISTS(SELECT 1 FROM event_games WHERE table_id=? AND status IN ('open','confirmed'))")
            .param(desk).query(Boolean.class).single();
    }

    @PutMapping("/desks/{desk}/games/{number}/seats/{seat}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    void report(@PathVariable long id,@PathVariable long desk,@PathVariable int number,@PathVariable long seat,
                @RequestBody @Valid Report input,@RequestHeader(value="Authorization",required=false) String auth) {
        long actor=accounts.requirePlayer(auth).id();
        Event event=event(id,true);
        Stage stage=checkCurrent(id,desk,number,event);
        requireSeatEditor(desk,seat,actor,event);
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
        rewards.lockAtStart(id);
        db.sql("UPDATE events SET status='running' WHERE id=? AND status='drawn'").param(id).update();
        db.sql("UPDATE event_stages SET status='running' WHERE id=? AND status='drawn'").param(stage.id()).update();
        socket.changedAfterCommit(id);
    }

    @DeleteMapping("/desks/{desk}/games/{number}/seats/{seat}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    void clearRank(@PathVariable long id,@PathVariable long desk,@PathVariable int number,@PathVariable long seat,
                   @RequestParam int rank,@RequestHeader(value="Authorization",required=false) String auth) {
        long actor=accounts.requirePlayer(auth).id();
        Event event=event(id,true);
        checkCurrent(id,desk,number,event);
        requireSeatEditor(desk,seat,actor,event);
        long game=db.sql("SELECT id FROM event_games WHERE table_id=? AND game_no=? AND status='open'")
            .params(desk,number).query(Long.class).optional()
            .orElseThrow(()->problem(HttpStatus.CONFLICT,"名次已变化，请刷新后重试"));
        int cleared=db.sql("""
            DELETE FROM event_game_results WHERE game_id=? AND seat_id=? AND state='submitted' AND `rank`=?
            """).params(game,seat,rank).update();
        if (cleared==0) throw problem(HttpStatus.CONFLICT,"名次已变化，请刷新后重试");
        db.sql("""
            INSERT INTO audit_events(event_id,actor_id,action,object_type,object_key,before_data,after_data)
            VALUES (?,?,'event.rank_cleared','event_game',?,JSON_OBJECT('rank',?),JSON_OBJECT('rank',NULL))
            """).params(id,actor,game+":"+seat,rank).update();
        socket.changedAfterCommit(id);
    }

    private void requireSeatEditor(long desk,long seat,long actor,Event event) {
        long player=db.sql("""
            SELECT r.user_id FROM event_table_seats s JOIN event_registrations r ON r.id=s.registration_id
            WHERE s.id=? AND s.table_id=? AND s.vacated_at IS NULL
            """).params(seat,desk).query(Long.class).optional().orElseThrow(()->problem(HttpStatus.NOT_FOUND,"桌位不存在"));
        if(actor!=player&&!accounts.canManageEvent(actor,event.organizer())) throw problem(HttpStatus.FORBIDDEN,"只能登记自己的成绩");
    }

    @PostMapping("/desks/{desk}/games/{number}/confirm")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    void confirm(@PathVariable long id,@PathVariable long desk,@PathVariable int number,
                 @RequestHeader(value="Authorization",required=false) String auth) {
        long actor=accounts.requirePlayer(auth).id();
        Event event=event(id,true);
        if(!accounts.canManageEvent(actor,event.organizer())&&!db.sql("""
            SELECT EXISTS(SELECT 1 FROM event_table_seats s
                JOIN event_registrations r ON r.id=s.registration_id
                WHERE s.table_id=? AND r.event_id=? AND s.vacated_at IS NULL AND r.user_id=? AND %s)
            """.formatted(CAPTAIN_SEAT)).params(desk,id,actor).query(Boolean.class).single())
            throw problem(HttpStatus.FORBIDDEN,"仅主办方、协办管理员或本桌队长可确认成绩");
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
        socket.changedAfterCommit(id);
        var tables=tables(stage.id());
        if (tables.stream().anyMatch(t->readyForGame(stage,t[0],nextGame(t[0])))) return;
        settle(id,actor,stage,tables);
    }

    private void settle(long event,long actor,Stage stage,List<long[]> tables) {
        var advancing=new ArrayList<EventDraws.Entry>();
        boolean teamRound=tables.getFirst()[2]>0 && teamAdvancement(event);
        Set<Long> teamQualifiers=teamRound?teamQualifiers(event,stage,tables):Set.of();
        for (long[] table:tables) {
            List<Standing> scores=finalOrder(standings(table[0]),stage.checkThreshold());
            for(int i=0;i<scores.size();i++) {
                Standing s=scores.get(i);
                boolean advanced=teamRound?teamQualifiers.contains(s.registration()):i<table[2];
                if(advanced) advancing.add(new EventDraws.Entry(s.registration(),s.snapshot()));
                db.sql("""
                    INSERT INTO event_stage_standings(event_id,stage_id,registration_id,score_revision,table_place,
                    stage_points,ordered_ranks,last_game_rank,tie_break_note,advanced) VALUES (?,?,?,1,?,?,?,?,?,?)
                    """).params(event,stage.id(),s.registration(),i+1,s.points(),s.ranks().toString(),s.last(),teamRound?"团队总分 → 全队名次逐项比较 → 首次取得各档名次的局次逐项比较（越晚越优先） → 战队编号":stage.checkThreshold()==null?"总分 → 各局最佳名次 → 最后一局":"听牌后第一 → 总分 → 各局最佳名次 → 最后一局",advanced).update();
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
            rewards.lockAtStart(event);
            rewards.createPayouts(event);
            db.sql("UPDATE events SET status='results_public' WHERE id=?").param(event).update();
        }
        else draws.drawNext(event,stage.version(),stage.number()+1,advancing);
    }

    // Counting each rank is equivalent to comparing the merged sorted placements.
    static final String TEAM_RANK_ORDER = """
        SUM(gr.`rank`=1) DESC,SUM(gr.`rank`=2) DESC,SUM(gr.`rank`=3) DESC,SUM(gr.`rank`=4) DESC,
        SUM(gr.`rank`=5) DESC,SUM(gr.`rank`=6) DESC,SUM(gr.`rank`=7) DESC,SUM(gr.`rank`=8) DESC,
        MIN(CASE WHEN gr.`rank`=1 THEN g.game_no END) DESC,
        MIN(CASE WHEN gr.`rank`=2 THEN g.game_no END) DESC,
        MIN(CASE WHEN gr.`rank`=3 THEN g.game_no END) DESC,
        MIN(CASE WHEN gr.`rank`=4 THEN g.game_no END) DESC,
        MIN(CASE WHEN gr.`rank`=5 THEN g.game_no END) DESC,
        MIN(CASE WHEN gr.`rank`=6 THEN g.game_no END) DESC,
        MIN(CASE WHEN gr.`rank`=7 THEN g.game_no END) DESC,
        MIN(CASE WHEN gr.`rank`=8 THEN g.game_no END) DESC
        """;

    private Set<Long> teamQualifiers(long event,Stage stage,List<long[]> tables) {
        int members=db.sql("SELECT team_size FROM events WHERE id=?").param(event).query(Integer.class).single();
        long quota=tables.stream().mapToLong(table->table[2]).sum()/members;
        return Set.copyOf(db.sql("""
            WITH ranked_teams AS (
                SELECT r.team_id,SUM(gr.points) AS total
                FROM event_games g JOIN event_tables t ON t.id=g.table_id
                JOIN event_draws d ON d.id=t.draw_id
                JOIN event_game_results gr ON gr.game_id=g.id AND gr.state='confirmed'
                JOIN event_table_seats s ON s.id=gr.seat_id
                JOIN event_registrations r ON r.id=s.registration_id
                WHERE d.stage_id=? AND d.status='published' AND g.status='confirmed' AND r.team_id IS NOT NULL
                GROUP BY r.team_id ORDER BY total DESC,%s,r.team_id LIMIT ?
            )
            SELECT r.id FROM event_registrations r JOIN ranked_teams q ON q.team_id=r.team_id
            WHERE r.event_id=? AND r.status='confirmed'
            """.formatted(TEAM_RANK_ORDER)).params(stage.id(),quota,event).query(Long.class).list());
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

    // ---- 批量查询：详情与历史页按桌循环时用，避免每桌一次往返 ----

    private record RawSeat(long desk,String seatId,String name,long userId,Integer rank,long registration,String teamName,boolean captain) {}

    private Map<Long,Integer> nextGames(List<Long> desks) {
        if (desks.isEmpty()) return Map.of();
        Map<Long,Integer> result=new HashMap<>();
        db.sql("""
            SELECT table_id,COALESCE(MAX(game_no),0)+1 FROM event_games
            WHERE table_id IN (:desks) AND status='confirmed' GROUP BY table_id
            """).param("desks",desks).query((RowCallbackHandler) rs -> result.put(rs.getLong(1),rs.getInt(2)));
        return result;
    }

    private Set<Long> desksWithPlayer(List<Long> desks,long actor) {
        if (desks.isEmpty()) return Set.of();
        return Set.copyOf(db.sql("""
            SELECT DISTINCT s.table_id FROM event_table_seats s JOIN event_registrations r ON r.id=s.registration_id
            WHERE s.table_id IN (:desks) AND s.vacated_at IS NULL AND r.user_id=:actor
            """).param("desks",desks).param("actor",actor).query(Long.class).list());
    }

    /** 当前未确认对局里已登记的名次。每桌最多只有一局 open，所以不用再按局号过滤。 */
    private Map<Long,List<RankClaim>> rankClaims(List<Long> desks) {
        if (desks.isEmpty()) return Map.of();
        Map<Long,List<RankClaim>> claims=new HashMap<>();
        db.sql("""
            SELECT g.table_id,gr.seat_id,gr.`rank` FROM event_game_results gr JOIN event_games g ON g.id=gr.game_id
            JOIN event_table_seats s ON s.id=gr.seat_id WHERE g.table_id IN (:desks) AND g.status='open'
              AND s.vacated_at IS NULL AND gr.`rank` IS NOT NULL
            """).param("desks",desks).query((RowCallbackHandler) rs ->
                claims.computeIfAbsent(rs.getLong(1),k->new ArrayList<>()).add(new RankClaim(rs.getString(2),rs.getInt(3))));
        return claims;
    }

    private Map<Long,List<RawSeat>> seats(List<Long> desks) {
        if (desks.isEmpty()) return Map.of();
        Map<Long,List<RawSeat>> seats=new HashMap<>();
        db.sql("""
            SELECT s.table_id,s.id,u.display_name,r.user_id,gr.`rank`,r.id,team.name,%s
            FROM event_table_seats s JOIN event_registrations r ON r.id=s.registration_id JOIN app_users u ON u.id=r.user_id
            LEFT JOIN event_teams team ON team.id=r.team_id
            LEFT JOIN event_games g ON g.table_id=s.table_id AND g.status='open'
            LEFT JOIN event_game_results gr ON gr.game_id=g.id AND gr.seat_id=s.id
            WHERE s.table_id IN (:desks) AND s.vacated_at IS NULL
            ORDER BY s.table_id,(r.team_id IS NULL),r.team_id,s.seat_no
            """.formatted(CAPTAIN_SEAT)).param("desks",desks).query((RowCallbackHandler) rs ->
                seats.computeIfAbsent(rs.getLong(1),k->new ArrayList<>()).add(new RawSeat(rs.getLong(1),rs.getString(2),
                    rs.getString(3),rs.getLong(4),rs.getObject(5,Integer.class),rs.getLong(6),rs.getString(7),rs.getBoolean(8))));
        return seats;
    }

    private Map<Long,List<Standing>> standingsByTable(List<Long> desks) {
        if (desks.isEmpty()) return Map.of();
        record GameRank(long desk,long registration,String snapshot,int game,int rank,int points) {}
        Map<Long,Map<Long,List<GameRank>>> byTable=new HashMap<>();
        db.sql("""
            SELECT g.table_id,s.registration_id,e.game_id_snapshot,g.game_no,r.`rank`,r.points FROM event_game_results r
            JOIN event_games g ON g.id=r.game_id JOIN event_table_seats s ON s.id=r.seat_id
            JOIN event_draw_entries e ON e.draw_id=s.draw_id AND e.registration_id=s.registration_id
            WHERE g.table_id IN (:desks) AND g.status='confirmed' AND r.state='confirmed' ORDER BY g.table_id,g.game_no
            """).param("desks",desks).query((RowCallbackHandler) rs -> {
                var rank=new GameRank(rs.getLong(1),rs.getLong(2),rs.getString(3),rs.getInt(4),rs.getInt(5),rs.getInt(6));
                byTable.computeIfAbsent(rank.desk(),k->new LinkedHashMap<>())
                    .computeIfAbsent(rank.registration(),k->new ArrayList<>()).add(rank);
            });
        Map<Long,List<Standing>> result=new HashMap<>();
        byTable.forEach((desk,byPlayer)->result.put(desk,byPlayer.values().stream().map(results->new Standing(
            results.getFirst().registration(),results.getFirst().snapshot(),
            results.stream().mapToInt(GameRank::points).sum(),
            results.stream().map(GameRank::rank).sorted().toList(),results.getLast().rank(),
            results.stream().map(game->new GameResult(game.game(),game.rank(),game.points())).toList()))
            .sorted(Comparator.comparingInt(Standing::points).reversed()
                .thenComparing(Standing::ranks,EventScores::compareRanks).thenComparingInt(Standing::last)).toList()));
        return result;
    }

    private Stage checkCurrent(long event,long desk,int number,Event state) {
        return checkCurrent(event,desk,number,state,true);
    }

    private Stage checkCurrent(long event,long desk,int number,Event state,boolean requireStarted) {
        if((requireStarted&&!state.started()) || !List.of("drawn","running").contains(state.state()))
            throw problem(HttpStatus.CONFLICT,"当前赛事不能报分");
        Stage current=stage(event).orElseThrow(()->problem(HttpStatus.CONFLICT,"赛事尚未分桌"));
        if(tables(current.id()).stream().noneMatch(table->table[0]==desk)||nextGame(desk)!=number||!readyForGame(current,desk,number))
            throw problem(HttpStatus.CONFLICT,"该桌局已结束或已推进");
        return current;
    }

    private boolean readyForGame(Stage stage,long desk,int number) {
        return readyForGame(stage,number,standings(desk));
    }

    private boolean readyForGame(Stage stage,int number,List<Standing> scores) {
        if(stage.status().equals("completed")) return false;
        if(stage.limit()==null) return scores.stream().noneMatch(s->s.points()>=stage.threshold());
        return number<=stage.limit() && (stage.checkThreshold()==null
            || checkWinner(scores,stage.checkThreshold()).isEmpty());
    }

    private static Optional<Standing> checkWinner(List<Standing> scores,int threshold) {
        return scores.stream().filter(score->score.last()==1
            && score.points()-score.games().getLast().points()>=threshold).findFirst();
    }

    private static List<Standing> finalOrder(List<Standing> scores,Integer threshold) {
        if(threshold==null) return scores;
        var winner=checkWinner(scores,threshold);
        if(winner.isEmpty()) return scores;
        var ordered=new ArrayList<>(scores);
        ordered.remove(winner.get());
        ordered.addFirst(winner.get());
        return ordered;
    }

    private Event event(long id,boolean lock) {
        return db.sql("SELECT organizer_id,status,starts_at<=UTC_TIMESTAMP(6) FROM events WHERE id=?"+(lock?" FOR UPDATE":""))
            .param(id).query((rs,row)->new Event(rs.getLong(1),rs.getString(2),rs.getBoolean(3))).optional()
            .orElseThrow(()->problem(HttpStatus.NOT_FOUND,"赛事不存在"));
    }
    private Optional<Stage> stage(long id) {
        return db.sql("""
            SELECT s.id,s.rule_version_id,s.stage_no,s.game_limit,s.points_threshold,
                CASE WHEN s.kind='final' THEN JSON_VALUE(v.rules,'$.checkThreshold' RETURNING UNSIGNED) END,s.status
            FROM event_stages s JOIN event_rule_versions v ON v.id=s.rule_version_id
            WHERE s.event_id=? ORDER BY s.stage_no DESC LIMIT 1
            """).param(id).query((rs,row)->new Stage(rs.getLong(1),rs.getLong(2),rs.getInt(3),
                rs.getObject(4,Integer.class),rs.getObject(5,Integer.class),rs.getObject(6,Integer.class),rs.getString(7))).optional();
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
