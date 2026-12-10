package cn.jiuguan;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.RowCallbackHandler;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import cn.jiuguan.service.AccountService;

@RestController
@RequestMapping("/api/v1/me/stats")
public class PlayerStatistics {
    private final JdbcClient db;
    private final AccountService accounts;

    record Performance(long games, long points, long wins, long topFour) {}
    record Streak(long current, long best, int unlockedAt, Integer nextGoal) {}
    record Achievements(Streak wins, Streak eighths) {}
    record PlayerAchievements(Achievements casual, Achievements competition,
                              @JsonInclude(JsonInclude.Include.NON_DEFAULT) boolean goldenDriver,
                              @JsonInclude(JsonInclude.Include.NON_DEFAULT) boolean belowMao) {}
    record Statistics(long carsJoined, long eventsPlayed, long carsHosted, Performance casual, Performance competition,
                      PlayerAchievements achievements) {}

    private static final int[] STREAK_GOALS = {2, 3, 5};
    private static final int GOLDEN_DRIVER_GOAL = 10;
    /** 「低于小毛」成就参照的战网 ID。留空即关闭该成就，避免把真人 ID 写死在源码里。 */
    private final String maoGameId;

    PlayerStatistics(JdbcClient db, AccountService accounts,
                     @Value("${jiuguan.achievements.below-mao-game-id:}") String maoGameId) {
        this.db = db;
        this.accounts = accounts;
        this.maoGameId = maoGameId == null ? "" : maoGameId.strip();
    }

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
            achievements(List.of(playerId), true).get(playerId), carsHosted >= GOLDEN_DRIVER_GOAL,
            belowMao(List.of(playerId)).contains(playerId));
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

    public record Badges(int wins, int eighths,
                  @JsonInclude(JsonInclude.Include.NON_DEFAULT) boolean goldenDriver,
                              @JsonInclude(JsonInclude.Include.NON_DEFAULT) boolean belowMao) {}

    public Map<String, Badges> publicBadges(List<String> ids, boolean competition) {
        Map<String, Badges> badges = new HashMap<>();
        Map<String, Long> hosted = competition ? Map.of() : completedCarsByCaptain(ids);
        Set<String> belowMao = belowMao(ids);
        achievements(ids, competition).forEach((id, achievements) -> {
            int wins = achievements.wins().unlockedAt();
            int eighths = achievements.eighths().unlockedAt();
            boolean goldenDriver = hosted.getOrDefault(id, 0L) >= GOLDEN_DRIVER_GOAL;
            boolean earnedBelowMao = belowMao.contains(id);
            if (wins > 0 || eighths > 0 || goldenDriver || earnedBelowMao) {
                badges.put(id, new Badges(wins, eighths, goldenDriver, earnedBelowMao));
            }
        });
        return badges;
    }

    private Set<String> belowMao(List<String> ids) {
        if (ids.isEmpty() || maoGameId.isEmpty()) return Set.of();
        return Set.copyOf(db.sql("""
            SELECT player.user_id
            FROM confirmed_car_history mao
            JOIN confirmed_car_history player
              ON player.car_id=mao.car_id AND player.round_no=mao.round_no
             AND player.user_id<>mao.user_id AND player.`rank`>mao.`rank`
            WHERE mao.game_id_snapshot=:mao AND player.user_id IN (:players)
            UNION
            SELECT player_registration.user_id
            FROM event_draw_entries mao_entry
            JOIN event_registrations mao_registration ON mao_registration.id=mao_entry.registration_id
            JOIN event_table_seats mao_seat ON mao_seat.registration_id=mao_entry.registration_id
              AND mao_seat.draw_id=mao_entry.draw_id
            JOIN event_game_results mao ON mao.seat_id=mao_seat.id AND mao.state='confirmed'
            JOIN event_games game ON game.id=mao.game_id AND game.status='confirmed'
            JOIN event_game_results player ON player.game_id=game.id AND player.state='confirmed'
              AND player.`rank`>mao.`rank`
            JOIN event_table_seats player_seat ON player_seat.id=player.seat_id
            JOIN event_registrations player_registration ON player_registration.id=player_seat.registration_id
            WHERE mao_entry.game_id_snapshot=:mao
              AND player_registration.user_id<>mao_registration.user_id
              AND player_registration.user_id IN (:players)
            """).param("players", ids.stream().map(Long::valueOf).toList())
            .param("mao", maoGameId).query(String.class).list());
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
