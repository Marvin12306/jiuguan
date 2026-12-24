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
@RequestMapping("/api/v1/admin/corrections/{kind}/{id}")
public class ScoreCorrections {
    private final CrownLedger ledger;
    private final OperationsSupport ops;
    private final JdbcTemplate db;
    private final EventScoreSocket socket;
    ScoreCorrections(CrownLedger ledger, OperationsSupport ops,EventScoreSocket socket) {
        this.ledger=ledger;
        this.ops=ops; db=ops.db; this.socket=socket;
    }

    record Place(long game,String label,long uid,String name,int position,long version) {}
    @GetMapping
    public List<Place> places(@PathVariable String kind,@PathVariable long id,@RequestHeader("Authorization") String auth) {
        ops.accounts.requireAdministrator(auth);
        check(Set.of("cars","events").contains(kind),"类型异常");
        return db.query(kind.equals("cars")?"""
            SELECT r.id,CONCAT('第',r.round_no,'局'),p.user_id,p.game_id_snapshot,p.`rank`,p.score_version
            FROM car_rounds r JOIN car_round_players p ON p.round_id=r.id
            WHERE r.car_id=? AND r.status='confirmed' AND p.excluded_at IS NULL AND p.`rank` IS NOT NULL
            ORDER BY r.round_no DESC,p.`rank`
            """:"""
            SELECT g.id,CONCAT('第',s.stage_no,'轮 · ',t.table_no,'桌 · ',g.game_no,'局'),a.user_id,u.display_name,x.`rank`,x.score_version
            FROM event_stages s JOIN event_draws d ON d.stage_id=s.id AND d.status='published'
            JOIN event_tables t ON t.draw_id=d.id JOIN event_games g ON g.table_id=t.id AND g.status='confirmed'
            JOIN event_game_results x ON x.game_id=g.id AND x.state='confirmed'
            JOIN event_table_seats seat ON seat.id=x.seat_id JOIN event_registrations a ON a.id=seat.registration_id
            JOIN app_users u ON u.id=a.user_id JOIN events e ON e.id=s.event_id
            WHERE s.event_id=? AND s.status='running' AND s.kind='qualifier' AND e.status='running'
            ORDER BY t.table_no,g.game_no,x.`rank`
            """,(r,i)->new Place(r.getLong(1),r.getString(2),r.getLong(3),r.getString(4),r.getInt(5),r.getLong(6)),id);
    }

    record Swap(Place first,Place second,String reason) {}
    @Transactional
    @PostMapping
    public void swap(@PathVariable String kind,@PathVariable long id,@RequestHeader("Authorization") String auth,@RequestBody Swap input) {
        long actor=ops.accounts.requireAdministrator(auth).id();
        boolean car=kind.equals("cars");
        if(car) ops.count("SELECT id FROM car_sessions WHERE id=? FOR UPDATE",id);
        else ops.manager(id,auth);
        var first=input.first();
        var second=input.second();
        var rows=places(kind,id,auth);
        check(first!=null && second!=null && first.game()==second.game() && first.uid()!=second.uid()
            && rows.contains(first) && rows.contains(second),"成绩已变化或已产生晋级结果，请重新核对");
        check(input.reason()!=null && !input.reason().isBlank(),"请填写纠错原因");
        if(car) {
            check(db.update("""
                UPDATE car_round_players SET `rank`=IF(user_id=?, ?, ?), score_version=score_version+1
                WHERE round_id=? AND user_id IN(?,?)
                """,first.uid(),second.position(),first.position(),first.game(),first.uid(),second.uid())==2,"纠错冲突");
        } else {
            // 暂时释放两个唯一名次；事务提交前恢复 confirmed，不重复触发对局结算。
            check(db.update("UPDATE event_game_results SET state='submitted' WHERE game_id=? AND state='confirmed' AND `rank` IN(?,?)",
                first.game(),first.position(),second.position())==2,"纠错冲突");
            check(db.update("""
                UPDATE event_game_results SET `rank`=IF(`rank`=?, ?, ?),state='confirmed',score_version=score_version+1
                WHERE game_id=? AND state='submitted' AND `rank` IN(?,?)
                """,first.position(),second.position(),first.position(),first.game(),first.position(),second.position())==2,"纠错冲突");
        }
        ops.rebuild(rows.stream().filter(r->r.game()==first.game()).map(Place::uid).distinct().sorted().toList());
        ledger.swap(car?"car":"event",first.game(),first.uid(),second.uid());
        ops.audit(actor,"score.corrected",car?"car":"event",id,first+" ↔ "+second+" "+input.reason());
        socket.changedAfterCommit(kind,id);
    }
}
