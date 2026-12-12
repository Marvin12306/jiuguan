package cn.jiuguan.mapper;

import java.util.List;
import org.apache.ibatis.annotations.*;

public interface AchievementDisplayMapper {
    record SeasonPoints(String id, String name, long winsBest, long eighthsBest) {}
    record Sponsor(long userId, int place) {}
    record Hidden(long userId, String achievement) {}
    record Current(long userId, String season, long winsCurrent, long winsBest, long eighthsCurrent, long eighthsBest) {}

    @Select("""
        <script>
        SELECT u.id AS user_id, season.name AS season,
            IF(season.id IS NULL, COALESCE(lifetime.wins_current,0),COALESCE(score.wins_current,0)) AS wins_current,
            IF(season.id IS NULL, COALESCE(lifetime.wins_best,0),COALESCE(score.wins_best,0)) AS wins_best,
            IF(season.id IS NULL, COALESCE(lifetime.eighths_current,0),COALESCE(score.eighths_current,0)) AS eighths_current,
            IF(season.id IS NULL, COALESCE(lifetime.eighths_best,0),COALESCE(score.eighths_best,0)) AS eighths_best
        FROM app_users u
        JOIN community_season_clock clock ON clock.id=1
        LEFT JOIN community_seasons season ON season.id=clock.active_season_id
        LEFT JOIN season_achievement_progress score ON score.season_id=season.id AND score.user_id=u.id
        LEFT JOIN player_achievement_progress lifetime ON lifetime.user_id=u.id
        WHERE u.id IN <foreach collection="ids" item="id" open="(" separator="," close=")">#{id}</foreach>
        </script>
        """)
    List<Current> current(@Param("ids") List<Long> ids);

    @Select("""
        SELECT CAST(season.id AS CHAR) AS id, season.name, score.wins_best, score.eighths_best
        FROM season_achievement_progress score JOIN community_seasons season ON season.id=score.season_id
        WHERE score.user_id=#{user} AND season.ends_at IS NOT NULL
          AND (score.wins_best >= 2 OR score.eighths_best >= 2)
        ORDER BY season.id DESC
        """)
    List<SeasonPoints> archive(long user);

    @Select("""
        SELECT donor.submitted_by AS user_id, ROW_NUMBER() OVER (
            ORDER BY SUM(donor.amount_fen) DESC, donor.submitted_by) AS place
        FROM community_pool_donations donor
        JOIN app_users u ON u.id=donor.submitted_by AND u.status='active'
        WHERE donor.confirmed_at IS NOT NULL AND donor.public_anonymous=FALSE
        GROUP BY donor.submitted_by ORDER BY place LIMIT 3
        """)
    List<Sponsor> sponsors();

    @Select("""
        <script>
        SELECT user_id, achievement FROM player_achievement_visibility WHERE user_id IN
        <foreach collection="ids" item="id" open="(" separator="," close=")">#{id}</foreach>
        </script>
        """)
    List<Hidden> hidden(@Param("ids") List<Long> ids);

    @Select("SELECT primary_achievement FROM app_users WHERE id=#{user}")
    String primary(long user);

    @Select("""
        <script>
        SELECT id AS user_id, primary_achievement FROM app_users WHERE id IN
        <foreach collection="ids" item="id" open="(" separator="," close=")">#{id}</foreach>
        </script>
        """)
    List<Primary> primaries(@Param("ids") List<Long> ids);

    @Update("UPDATE app_users SET primary_achievement=#{primary} WHERE id=#{user}")
    void setPrimary(long user, String primary);

    @Select("SELECT id FROM app_users WHERE id=#{user} FOR UPDATE")
    long lockPlayer(long user);

    @Delete("DELETE FROM player_achievement_visibility WHERE user_id=#{user}")
    void clearHidden(long user);

    @Insert("INSERT INTO player_achievement_visibility(user_id,achievement) VALUES(#{user},#{achievement})")
    void hide(long user, String achievement);

    record Primary(long userId, String achievement) {}
}
