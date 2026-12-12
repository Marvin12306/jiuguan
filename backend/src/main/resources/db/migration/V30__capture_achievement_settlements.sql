CREATE TABLE IF NOT EXISTS player_achievement_reconciliation (
    user_id BIGINT PRIMARY KEY,
    pending_count TINYINT NOT NULL CHECK (pending_count IN (1, 2))
);

DELIMITER $$
CREATE TRIGGER IF NOT EXISTS car_achievement_confirmation AFTER UPDATE ON car_rounds
FOR EACH ROW
BEGIN
    IF OLD.status <> 'confirmed' AND NEW.status = 'confirmed' THEN
        INSERT INTO player_achievement_reconciliation(user_id, pending_count)
        SELECT people.user_id, 1 FROM (
            SELECT p.user_id FROM car_round_players p
            WHERE p.round_id = NEW.id AND p.excluded_at IS NULL AND p.`rank` IS NOT NULL
            UNION SELECT c.captain_id FROM car_sessions c WHERE c.id = NEW.car_id
        ) people ORDER BY people.user_id
        ON DUPLICATE KEY UPDATE pending_count = 2;
    END IF;
END$$

CREATE TRIGGER IF NOT EXISTS event_achievement_confirmation AFTER UPDATE ON event_games
FOR EACH ROW
BEGIN
    IF OLD.status <> 'confirmed' AND NEW.status = 'confirmed' THEN
        INSERT INTO player_achievement_reconciliation(user_id, pending_count)
        SELECT DISTINCT registration.user_id, 1
        FROM event_game_results result
        JOIN event_table_seats seat ON seat.id = result.seat_id
        JOIN event_registrations registration ON registration.id = seat.registration_id
        WHERE result.game_id = NEW.id AND result.state = 'confirmed' AND result.`rank` IS NOT NULL
        ORDER BY registration.user_id
        ON DUPLICATE KEY UPDATE pending_count = 2;
    END IF;
END$$
DELIMITER ;

-- Queue a full reconciliation after both triggers exist. This covers old writes after V29,
-- including any made while these triggers were being installed.
INSERT INTO player_achievement_reconciliation(user_id, pending_count)
SELECT id, 2 FROM app_users ORDER BY id
ON DUPLICATE KEY UPDATE pending_count = 2;
