package cn.jiuguan.mapper;

import cn.jiuguan.mapper.model.EventDrawEntryRow;
import java.util.List;
import org.apache.ibatis.annotations.*;

public interface EventSeatingMapper {
    record Meeting(long firstPlayer, long secondPlayer, int times) {}

    @Select("""
        SELECT a.registration_id AS first_player, b.registration_id AS second_player, COUNT(*) AS times
        FROM event_tables t JOIN event_games g ON g.table_id = t.id AND g.status = 'confirmed'
        JOIN event_game_results x ON x.game_id = g.id AND x.state = 'confirmed'
        JOIN event_game_results y ON y.game_id = g.id AND y.state = 'confirmed'
        JOIN event_table_seats a ON a.id = x.seat_id
        JOIN event_table_seats b ON b.id = y.seat_id AND b.registration_id > a.registration_id
        WHERE t.draw_id = #{draw}
        GROUP BY a.registration_id, b.registration_id
        """)
    List<Meeting> meetings(long draw);

    @Update("UPDATE event_table_seats SET vacated_at=UTC_TIMESTAMP(6) WHERE draw_id=#{draw} AND vacated_at IS NULL AND seated_at<=UTC_TIMESTAMP(6)")
    int retireSeats(long draw);

    @Insert("""
        <script>
        INSERT INTO event_table_seats(draw_id, table_id, seat_no, registration_id, seated_at) VALUES
        <foreach collection="slots" item="slot" separator=",">
            (#{draw}, #{slot.tableId}, #{slot.number}, #{slot.registration}, UTC_TIMESTAMP(6))
        </foreach>
        </script>
        """)
    int placeSeats(@Param("draw") long draw, @Param("slots") List<Seat> slots);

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
