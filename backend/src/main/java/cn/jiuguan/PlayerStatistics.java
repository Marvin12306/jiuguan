package cn.jiuguan;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.RowCallbackHandler;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Isolation;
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
    record Streak(long current, long best, int unlockedAt, Integer nextGoal) {}
    record Achievements(Streak wins, Streak eighths) {}
    record PlayerAchievements(Achievements casual, Achievements competition,
                              @JsonInclude(JsonInclude.Include.NON_DEFAULT) boolean goldenDriver) {}
    record Statistics(long carsJoined, long eventsPlayed, long carsHosted, Performance casual, Performance competition,
                      PlayerAchievements achievements) {}

    private static final int[] STREAK_GOALS = {2, 3, 5};
    private static final int GOLDEN_DRIVER_GOAL = 10;

    private static class StreakCounter {
        private long current;
        private long best;

        void record(boolean matched) {
            current = matched ? current + 1 : 0;
            best = Math.max(best, current);
        }

        Streak result() {
            int unlockedAt = 0;
            for (int goal : STREAK_GOALS) {
                if (current < goal) return new Streak(current, best, unlockedAt, goal);
                unlockedAt = goal;
            }
            return new Streak(current, best, unlockedAt, null);
        }
    }

    private static class AchievementCounter {
        private final StreakCounter wins = new StreakCounter();
        private final StreakCounter eighths = new StreakCounter();

        void record(int rank) {
            wins.record(rank == 1);
            eighths.record(rank == 8);
        }

        Achievements result() {
            return new Achievements(wins.result(), eighths.result());
        }
    }

    @GetMapping
    @Transactional(readOnly=true, isolation=Isolation.REPEATABLE_READ)
    Statistics view(@RequestHeader(value="Authorization", required=false) String auth) {
        long player=accounts.requirePlayer(auth).id();
        String playerId = Long.toString(player);
        long carsHosted = completedCarsByCaptain(List.of(playerId)).getOrDefault(playerId, 0L);
        var achievements = new PlayerAchievements(achievements(List.of(playerId), false).get(playerId),
            achievements(List.of(playerId), true).get(playerId), carsHosted >= GOLDEN_DRIVER_GOAL);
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
            """).param("player",player).query((rs,row)->new Statistics(rs.getLong(1),rs.getLong(10),carsHosted,
                performance(rs,2),performance(rs,6),achievements)).single();
    }

    record Badges(int wins, int eighths,
                  @JsonInclude(JsonInclude.Include.NON_DEFAULT) boolean goldenDriver) {}

    Map<String, Badges> publicBadges(List<String> ids, boolean competition) {
        Map<String, Badges> badges = new HashMap<>();
        Map<String, Long> hosted = competition ? Map.of() : completedCarsByCaptain(ids);
        achievements(ids, competition).forEach((id, achievements) -> {
            int wins = achievements.wins().unlockedAt();
            int eighths = achievements.eighths().unlockedAt();
            boolean goldenDriver = hosted.getOrDefault(id, 0L) >= GOLDEN_DRIVER_GOAL;
            if (wins > 0 || eighths > 0 || goldenDriver) badges.put(id, new Badges(wins, eighths, goldenDriver));
        });
        return badges;
    }

    private Map<String, Long> completedCarsByCaptain(List<String> ids) {
        if (ids.isEmpty()) return Map.of();
        Map<String, Long> completed = new HashMap<>();
        db.sql("""
            SELECT car.captain_id, COUNT(*) AS total
            FROM car_sessions car
            WHERE car.captain_id IN (:players) AND EXISTS (
                SELECT 1 FROM confirmed_car_history history
                WHERE history.car_id=car.id
                GROUP BY history.round_no HAVING COUNT(DISTINCT history.`rank`)=8
            )
            GROUP BY car.captain_id
            """).param("players", ids.stream().map(Long::valueOf).toList()).query((RowCallbackHandler) rs ->
                completed.put(rs.getString(1), rs.getLong("total")));
        return completed;
    }

    private Map<String, Achievements> achievements(List<String> ids, boolean competition) {
        if (ids.isEmpty()) return Map.of();
        Map<String, AchievementCounter> counters = new HashMap<>();
        ids.forEach(id -> counters.put(id, new AchievementCounter()));
        String query = competition ? """
            SELECT registration.user_id, gr.`rank` AS placement
            FROM event_registrations registration
            JOIN event_table_seats seat ON seat.registration_id=registration.id
            JOIN event_game_results gr ON gr.seat_id=seat.id AND gr.state='confirmed'
            JOIN event_games game ON game.id=gr.game_id AND game.status='confirmed'
            WHERE registration.user_id IN (:players)
            ORDER BY registration.user_id, game.confirmed_at, game.id
            """ : """
            SELECT user_id, `rank` AS placement FROM confirmed_car_history
            WHERE user_id IN (:players)
            ORDER BY user_id, confirmed_at, car_id, round_no
            """;
        db.sql(query).param("players", ids.stream().map(Long::valueOf).toList()).query((RowCallbackHandler) rs ->
            counters.get(rs.getString(1)).record(rs.getInt("placement")));
        Map<String, Achievements> results = new HashMap<>();
        counters.forEach((id, counter) -> results.put(id, counter.result()));
        return results;
    }

    private static Performance performance(ResultSet rs,int column) throws SQLException {
        return new Performance(rs.getLong(column),rs.getLong(column+1),rs.getLong(column+2),rs.getLong(column+3));
    }
}
