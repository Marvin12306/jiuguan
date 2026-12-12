CREATE TABLE community_seasons (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(80) NOT NULL UNIQUE,
    starts_at DATETIME(6) NOT NULL,
    ends_at DATETIME(6) NULL,
    created_by BIGINT NOT NULL,
    FOREIGN KEY (created_by) REFERENCES app_users(id)
) ENGINE=InnoDB;

CREATE TABLE community_season_clock (
    id TINYINT PRIMARY KEY CHECK (id = 1),
    active_season_id BIGINT NULL,
    FOREIGN KEY (active_season_id) REFERENCES community_seasons(id)
) ENGINE=InnoDB;

INSERT INTO community_season_clock(id) VALUES (1);

CREATE TABLE season_hosted_rounds (
    round_id BIGINT PRIMARY KEY,
    season_id BIGINT NOT NULL,
    captain_id BIGINT NOT NULL,
    INDEX season_hosted_captains (season_id, captain_id),
    FOREIGN KEY (season_id) REFERENCES community_seasons(id),
    FOREIGN KEY (round_id) REFERENCES car_rounds(id) ON DELETE CASCADE,
    FOREIGN KEY (captain_id) REFERENCES app_users(id)
) ENGINE=InnoDB;

DELIMITER $$
CREATE TRIGGER car_season_confirmation AFTER UPDATE ON car_rounds
FOR EACH ROW
BEGIN
    DECLARE current_season BIGINT;
    IF OLD.status <> 'confirmed' AND NEW.status = 'confirmed'
       AND (SELECT COUNT(DISTINCT p.`rank`) FROM car_round_players p
            WHERE p.round_id = NEW.id AND p.excluded_at IS NULL) = 8 THEN
        -- Keep this lock until the settlement commits, so switching cannot split a confirmation.
        SELECT active_season_id INTO current_season FROM community_season_clock WHERE id = 1 FOR SHARE;
        IF current_season IS NOT NULL THEN
            INSERT INTO season_hosted_rounds(round_id, season_id, captain_id)
            SELECT NEW.id, current_season, car.captain_id FROM car_sessions car WHERE car.id = NEW.car_id
            ON DUPLICATE KEY UPDATE round_id = NEW.id;
        END IF;
    END IF;
END$$
DELIMITER ;
