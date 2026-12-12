package cn.jiuguan.mapper;

import java.util.List;
import org.apache.ibatis.annotations.*;

public interface PlayerAchievementMapper {
    record Placement(long userId, int placement, String gameId) {}
    record StreakCounts(long winsCurrent, long winsBest, long eighthsCurrent, long eighthsBest) {}
    record Progress(String playerId, long winsCurrent, long winsBest, int winsLevel,
                    long eighthsCurrent, long eighthsBest, int eighthsLevel, boolean goldenDriver, boolean belowMao) {}

    @Insert("""
        INSERT IGNORE INTO player_achievement_reference_setting(id, reference_game_id) VALUES (1, #{reference})
        """)
    int initializeReference(String reference);

    @Select("SELECT reference_game_id FROM player_achievement_reference_setting WHERE id = 1")
    String reference();

    @Select("SELECT reference_game_id FROM player_achievement_reference_setting WHERE id = 1 FOR SHARE")
    String lockReference();

    @Insert("""
        INSERT INTO player_achievement_reference_setting(id, reference_game_id) VALUES (1, #{reference})
        ON DUPLICATE KEY UPDATE reference_game_id = #{reference}
        """)
    void setReference(String reference);

    @Select("""
        SELECT user_id, `rank` AS placement, game_id_snapshot AS game_id
        FROM car_round_players WHERE round_id = #{round} AND excluded_at IS NULL AND `rank` IS NOT NULL
        ORDER BY user_id
        """)
    List<Placement> carPlacements(long round);

    @Select("""
        SELECT registration.user_id, result.`rank` AS placement, entry.game_id_snapshot AS game_id
        FROM event_game_results result JOIN event_table_seats seat ON seat.id = result.seat_id
        JOIN event_registrations registration ON registration.id = seat.registration_id
        LEFT JOIN event_draw_entries entry ON entry.draw_id = seat.draw_id AND entry.registration_id = seat.registration_id
        WHERE result.game_id = #{game} AND result.state = 'submitted'
        ORDER BY registration.user_id
        """)
    List<Placement> eventPlacements(long game);

    @Insert("""
        <script>
        INSERT INTO player_achievement_progress(user_id) VALUES
        <foreach collection="ids" item="id" separator=",">(#{id})</foreach>
        ON DUPLICATE KEY UPDATE user_id = user_id
        </script>
        """)
    void lockProgress(@Param("ids") List<Long> ids);

    @Update("""
        UPDATE player_achievement_progress
        SET wins_current = IF(#{placement} = 1, wins_current + 1, 0),
            wins_best = GREATEST(wins_best, wins_current),
            eighths_current = IF(#{placement} = 8, eighths_current + 1, 0),
            eighths_best = GREATEST(eighths_best, eighths_current)
        WHERE user_id = #{user}
        """)
    void record(long user, int placement);

    @Update("UPDATE player_achievement_progress SET golden_driver = TRUE WHERE user_id = #{user}")
    void awardGoldenDriver(long user);

    @Insert("""
        INSERT IGNORE INTO player_achievement_reference_awards(user_id, reference_game_id)
        VALUES(#{user}, #{reference})
        """)
    void awardBelowReference(long user, String reference);

    @Select("SELECT user_id FROM player_achievement_reconciliation ORDER BY user_id LIMIT 100")
    List<Long> pendingPlayers();

    @Select("SELECT pending_count FROM player_achievement_reconciliation WHERE user_id = #{user} FOR UPDATE")
    Integer lockPending(long user);

    @Delete("DELETE FROM player_achievement_reconciliation WHERE user_id = #{user}")
    void clearPending(long user);

    StreakCounts rebuildStreaks(@Param("user") long user);

    @Update("""
        UPDATE player_achievement_progress
        SET wins_current = #{counts.winsCurrent}, wins_best = #{counts.winsBest},
            eighths_current = #{counts.eighthsCurrent}, eighths_best = #{counts.eighthsBest}
        WHERE user_id = #{user}
        """)
    void replaceStreaks(@Param("user") long user, @Param("counts") StreakCounts counts);

    void backfillReferenceAwards(@Param("reference") String reference, @Param("user") Long user);

    List<Progress> progress(@Param("ids") List<Long> ids);
}
