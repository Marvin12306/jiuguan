package cn.jiuguan;

import java.sql.ResultSet;
import java.sql.SQLException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/me/stats")
class PlayerStatistics {
    private final JdbcClient db;
    private final Accounts accounts;

    PlayerStatistics(JdbcClient db, Accounts accounts) {
        this.db = db;
        this.accounts = accounts;
    }

    record Performance(long games, long points, long wins, long topFour) {}
    record Statistics(long carsJoined, long eventsPlayed, Performance casual, Performance competition) {}

    @GetMapping
    @Transactional(readOnly=true)
    Statistics view(@RequestHeader(value="Authorization", required=false) String auth) {
        long player=accounts.requirePlayer(auth).id();
        return db.sql("""
            SELECT (SELECT COUNT(DISTINCT car_id) FROM car_members WHERE user_id=:player) AS cars_joined,
                   casual.games,casual.points,casual.wins,casual.top_four,
                   competition.games,competition.points,competition.wins,competition.top_four,competition.events_played
            FROM (
                SELECT COUNT(*) AS games,COALESCE(SUM(points),0) AS points,
                       COUNT(CASE WHEN `rank`=1 THEN 1 END) AS wins,
                       COUNT(CASE WHEN `rank`<=4 THEN 1 END) AS top_four
                FROM confirmed_car_history WHERE user_id=:player
            ) casual CROSS JOIN (
                SELECT COUNT(*) AS games,COALESCE(SUM(gr.points),0) AS points,
                       COUNT(CASE WHEN gr.`rank`=1 THEN 1 END) AS wins,
                       COUNT(CASE WHEN gr.`rank`<=4 THEN 1 END) AS top_four,
                       COUNT(DISTINCT registration.event_id) AS events_played
                FROM event_registrations registration
                JOIN event_table_seats seat ON seat.registration_id=registration.id
                JOIN event_game_results gr ON gr.seat_id=seat.id AND gr.state='confirmed'
                JOIN event_games game ON game.id=gr.game_id AND game.status='confirmed'
                WHERE registration.user_id=:player
            ) competition
            """).param("player",player).query((rs,row)->new Statistics(rs.getLong(1),rs.getLong(10),
                performance(rs,2),performance(rs,6))).single();
    }

    private static Performance performance(ResultSet rs,int column) throws SQLException {
        return new Performance(rs.getLong(column),rs.getLong(column+1),rs.getLong(column+2),rs.getLong(column+3));
    }
}
