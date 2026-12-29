package cn.jiuguan.mapper;

import cn.jiuguan.dto.AchievementPresentation;
import java.util.List;
import org.apache.ibatis.annotations.*;

public interface AchievementDisplayMapper {
    record SeasonPoints(String id, String name, long winsBest, long eighthsBest) {}
    record Sponsor(long userId, int place) {}
    record Hidden(long userId, String achievement) {}
    record Current(long userId, Long seasonId, String season, long winsCurrent, long winsBest, long eighthsCurrent, long eighthsBest) {}

    @Select("""
        <script>
        SELECT u.id AS user_id, season.id AS season_id, season.name AS season,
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
        SELECT user_id, place FROM community_sponsor_order WHERE place <= 3 ORDER BY place
        """)
    List<Sponsor> sponsors();

    @Select("""
        <script>
        SELECT user_id, achievement FROM player_achievement_visibility WHERE user_id IN
        <foreach collection="ids" item="id" open="(" separator="," close=")">#{id}</foreach>
        </script>
        """)
    List<Hidden> hidden(@Param("ids") List<Long> ids);

    @Select("""
        <script>
        SELECT u.id AS user_id, u.primary_achievement AS achievement,
               COALESCE(p.is_visible,TRUE) AS visible,COALESCE(p.primary_visible,TRUE) AS primary_visible,
               COALESCE(p.background,'auto') AS background
        FROM app_users u LEFT JOIN player_achievement_presentation p ON p.user_id=u.id WHERE u.id IN
        <foreach collection="ids" item="id" open="(" separator="," close=")">#{id}</foreach>
        </script>
        """)
    List<Primary> primaries(@Param("ids") List<Long> ids);

    @Insert("""
        INSERT INTO player_achievement_presentation(user_id,is_visible,primary_visible,background)
        VALUES(#{user},COALESCE(#{p.visible},TRUE),COALESCE(#{p.primaryVisible},TRUE),COALESCE(#{p.background},'auto'))
        ON DUPLICATE KEY UPDATE is_visible=COALESCE(#{p.visible},is_visible),
            primary_visible=COALESCE(#{p.primaryVisible},primary_visible),background=COALESCE(#{p.background},background)
        """)
    void updatePresentation(@Param("user") long user,@Param("p") AchievementPresentation presentation);

    @Update("UPDATE app_users SET primary_achievement=#{primary} WHERE id=#{user}")
    void setPrimary(long user, String primary);

    @Select("SELECT id FROM app_users WHERE id=#{user} FOR UPDATE")
    long lockPlayer(long user);

    @Delete("DELETE FROM player_achievement_visibility WHERE user_id=#{user}")
    void clearHidden(long user);

    @Insert("INSERT INTO player_achievement_visibility(user_id,achievement) VALUES(#{user},#{achievement})")
    void hide(long user, String achievement);

    record Primary(long userId, String achievement, boolean visible, boolean primaryVisible, String background) {
        public AchievementPresentation presentation() {
            return new AchievementPresentation(visible,primaryVisible,background);
        }
    }
}
