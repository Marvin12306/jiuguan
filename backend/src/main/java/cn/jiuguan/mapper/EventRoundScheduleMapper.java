package cn.jiuguan.mapper;

import java.time.LocalDateTime;
import java.util.List;
import org.apache.ibatis.annotations.*;

public interface EventRoundScheduleMapper {
    record Slot(int number, LocalDateTime startsAt) {}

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
