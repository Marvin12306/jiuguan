package cn.jiuguan.mapper;

import java.time.LocalDateTime;
import java.util.List;
import org.apache.ibatis.annotations.*;

public interface EventRoundScheduleMapper {
    record Slot(int number, LocalDateTime startsAt) {}

    record Rule(Integer regularGames, Integer advancePerTable, String advanceTotals, Integer finalGames,
                Integer finalThreshold, Integer checkThreshold, Integer rotationEvery) {}
    record Published(int stageNo, String kind, String status, boolean reviewDue, Integer advanceTotal,
                     Integer gameLimit, Integer pointsThreshold, int tableNo, int expectedPlayers,
                     int advanceCount, int confirmedGames, int reportedGames) {}

    // 玩家可能无权读取主办方的私有模板。只读取本场已生效的公开规则，不按模板名匹配。
    @Select("""
        SELECT JSON_VALUE(v.rules, '$.regularGames' RETURNING UNSIGNED) AS regular_games,
               JSON_VALUE(v.rules, '$.advancePerTable' RETURNING UNSIGNED) AS advance_per_table,
               JSON_VALUE(v.rules, '$.advanceTotals' RETURNING CHAR(128)) AS advance_totals,
               JSON_VALUE(v.rules, '$.finalGames' RETURNING UNSIGNED) AS final_games,
               JSON_VALUE(v.rules, '$.finalThreshold' RETURNING UNSIGNED) AS final_threshold,
               JSON_VALUE(v.rules, '$.checkThreshold' RETURNING UNSIGNED) AS check_threshold,
               JSON_VALUE(v.rules, '$.rotationEvery' RETURNING UNSIGNED) AS rotation_every
        FROM events e JOIN event_rule_versions v ON v.id=e.active_rule_version_id
        WHERE e.id=#{event}
        """)
    Rule rule(long event);

    @Select("""
        SELECT s.stage_no, s.kind, s.status, s.review_due, s.advance_total, s.game_limit, s.points_threshold,
               t.table_no, t.expected_players, t.advance_count,
               COUNT(CASE WHEN g.status='confirmed' THEN 1 END) AS confirmed_games, COUNT(g.id) AS reported_games
        FROM event_stages s JOIN event_draws d ON d.stage_id=s.id AND d.status='published'
        JOIN event_tables t ON t.draw_id=d.id
        LEFT JOIN event_games g ON g.table_id=t.id AND g.status IN ('open','confirmed')
        WHERE s.event_id=#{event}
        GROUP BY s.id, t.id ORDER BY s.stage_no,t.table_no
        """)
    List<Published> published(long event);

    @Select("SELECT stage_no AS number, starts_at FROM event_round_schedule WHERE event_id = #{event} ORDER BY stage_no")
    List<Slot> select(long event);

    @Select("""
        SELECT DISTINCT stage.stage_no
        FROM event_stages stage
        JOIN event_draws draw ON draw.stage_id = stage.id
        JOIN event_tables desk ON desk.draw_id = draw.id
        JOIN event_games game ON game.table_id = desk.id
        WHERE stage.event_id = #{event}
        """)
    List<Integer> startedRounds(long event);

    @Delete("DELETE FROM event_round_schedule WHERE event_id = #{event}")
    void delete(long event);

    @Insert("""
        INSERT INTO event_round_schedule(event_id, stage_no, starts_at)
        VALUES (#{event}, #{number}, #{startsAt})
        """)
    void insert(long event, int number, LocalDateTime startsAt);
}
