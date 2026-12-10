package cn.jiuguan;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import cn.jiuguan.service.AccountService;

@RestController
@RequestMapping("/api/v1")
class Leaderboards {
    private final JdbcClient db;
    private final AccountService accounts;

    Leaderboards(JdbcClient db, AccountService accounts) {
        this.db = db;
        this.accounts = accounts;
    }

    record Row(long rank, String name, boolean anonymous, long points, long games) {}
    record Privacy(@NotNull Boolean anonymous) {}

    @GetMapping("/leaderboards")
    List<Row> rankings(@RequestParam(defaultValue="casual") String mode) {
        String totals = switch (mode) {
            case "casual" -> """
                SELECT user_id,SUM(points) AS points,COUNT(*) AS games
                FROM confirmed_car_history GROUP BY user_id
                """;
            case "competition" -> """
                SELECT r.user_id,SUM(gr.points) AS points,COUNT(*) AS games
                FROM event_registrations r
                JOIN events e ON e.id=r.event_id
                JOIN event_table_seats s ON s.registration_id=r.id
                JOIN event_game_results gr ON gr.seat_id=s.id AND gr.state='confirmed'
                JOIN event_games g ON g.id=gr.game_id AND g.status='confirmed'
                WHERE e.status<>'cancelled'
                GROUP BY r.user_id
                """;
            default -> throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"请选择有效榜单");
        };
        return db.sql("""
            SELECT RANK() OVER (ORDER BY score.points DESC) AS place,
                   CASE WHEN u.leaderboard_anonymous THEN '匿名玩家' ELSE u.display_name END,
                   u.leaderboard_anonymous,score.points,score.games
            FROM (
            """+totals+"""
            ) score JOIN app_users u ON u.id=score.user_id
            WHERE u.status='active'
            ORDER BY score.points DESC,u.id LIMIT 100
            """).query((rs,row)->new Row(rs.getLong(1),rs.getString(2),rs.getBoolean(3),rs.getLong(4),rs.getLong(5))).list();
    }

    @GetMapping("/me/leaderboard-privacy")
    Privacy privacy(@RequestHeader(value="Authorization",required=false) String auth) {
        long user=accounts.requirePlayer(auth).id();
        return new Privacy(db.sql("SELECT leaderboard_anonymous FROM app_users WHERE id=?")
            .param(user).query(Boolean.class).single());
    }

    @PutMapping("/me/leaderboard-privacy")
    Privacy update(@RequestHeader(value="Authorization",required=false) String auth,@Valid @RequestBody Privacy input) {
        long user=accounts.requirePlayer(auth).id();
        db.sql("UPDATE app_users SET leaderboard_anonymous=? WHERE id=?").params(input.anonymous(),user).update();
        return input;
    }
}
