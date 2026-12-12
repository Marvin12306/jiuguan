package cn.jiuguan.mapper;

import cn.jiuguan.mapper.model.EventDrawEntryRow;
import java.util.List;
import org.apache.ibatis.annotations.*;

public interface EventSeatingMapper {
    record Settings(String mode, Integer firstRoundTeamLimit) {}
    record Table(long id, int number, int capacity) {}
    record Seat(long id, long tableId, int number, long registration, long userId, Long teamId) {}

    @Select("SELECT mode, first_round_team_limit FROM event_seating_settings WHERE event_id = #{event}")
    Settings settings(long event);

    @Insert("""
        INSERT INTO event_seating_settings(event_id, mode, first_round_team_limit)
        VALUES(#{event}, #{mode}, #{limit})
        """)
    void insert(long event, String mode, Integer limit);

    @Select("SELECT id FROM event_draws WHERE stage_id = #{stage} AND status = 'published'")
    Long publishedDraw(long stage);

    @Select("SELECT id, table_no AS number, expected_players AS capacity FROM event_tables WHERE draw_id = #{draw} ORDER BY table_no")
    List<Table> tables(long draw);

    @Select("""
        SELECT seat.id, seat.table_id, seat.seat_no AS number, seat.registration_id AS registration, r.user_id, r.team_id
        FROM event_table_seats seat JOIN event_registrations r ON r.id = seat.registration_id
        WHERE seat.draw_id = #{draw} AND seat.vacated_at IS NULL ORDER BY seat.table_id, seat.seat_no
        """)
    List<Seat> seats(long draw);

    @Select("""
        SELECT e.registration_id AS registration, e.game_id_snapshot AS game_id, r.team_id
        FROM event_draw_entries e JOIN event_registrations r ON r.id = e.registration_id
        WHERE e.draw_id = #{draw} AND r.status = 'confirmed' ORDER BY r.id
        """)
    List<EventDrawEntryRow> entries(long draw);

    @Select("""
        SELECT r.id FROM event_draw_entries e JOIN event_registrations r ON r.id = e.registration_id
        WHERE e.draw_id = #{draw} AND r.user_id = #{actor} AND r.status = 'confirmed'
        """)
    Long registration(long draw, long actor);

    @Select("""
        SELECT EXISTS(SELECT 1 FROM event_games g JOIN event_tables t ON t.id = g.table_id WHERE t.draw_id = #{draw})
        """)
    boolean reportingStarted(long draw);

    @Select("""
        SELECT EXISTS(
          SELECT 1 FROM event_draws d JOIN event_seating_settings cfg ON cfg.event_id = d.event_id AND cfg.mode = 'free'
          JOIN event_tables t ON t.draw_id = d.id
          WHERE d.stage_id = #{stage} AND d.status = 'published'
            AND t.expected_players <> (SELECT COUNT(*) FROM event_table_seats s
                                      WHERE s.table_id = t.id AND s.vacated_at IS NULL))
        """)
    boolean awaitingSeats(long stage);
}
