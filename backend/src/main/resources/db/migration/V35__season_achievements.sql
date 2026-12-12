CREATE TABLE season_achievement_progress (
    season_id BIGINT NOT NULL,
    user_id BIGINT NOT NULL,
    wins_current BIGINT NOT NULL,
    wins_best BIGINT NOT NULL,
    eighths_current BIGINT NOT NULL,
    eighths_best BIGINT NOT NULL,
    PRIMARY KEY (season_id,user_id),
    INDEX season_achievement_user(user_id,season_id),
    FOREIGN KEY (season_id) REFERENCES community_seasons(id),
    FOREIGN KEY (user_id) REFERENCES app_users(id)
) ENGINE=InnoDB;

CREATE TABLE player_achievement_visibility (
    user_id BIGINT NOT NULL,
    achievement VARCHAR(24) NOT NULL CHECK (achievement IN ('wins','eighths','goldenDriver','belowMao','sponsor')),
    PRIMARY KEY (user_id,achievement),
    FOREIGN KEY (user_id) REFERENCES app_users(id)
) ENGINE=InnoDB;

DELIMITER $$
CREATE TRIGGER car_season_achievement_confirmation AFTER UPDATE ON car_rounds
FOR EACH ROW
BEGIN
    DECLARE current_season BIGINT;
    IF OLD.status <> 'confirmed' AND NEW.status = 'confirmed' THEN
        SELECT active_season_id INTO current_season FROM community_season_clock WHERE id = 1 FOR SHARE;
        IF current_season IS NOT NULL THEN
            INSERT INTO season_achievement_progress(season_id,user_id,wins_current,wins_best,eighths_current,eighths_best)
            SELECT current_season, p.user_id, p.`rank`=1, p.`rank`=1, p.`rank`=8, p.`rank`=8
            FROM car_round_players p
            WHERE p.round_id=NEW.id AND p.excluded_at IS NULL AND p.`rank` IS NOT NULL
            ORDER BY p.user_id
            ON DUPLICATE KEY UPDATE
                wins_current=IF(p.`rank`=1,wins_current+1,0),
                wins_best=GREATEST(wins_best,wins_current),
                eighths_current=IF(p.`rank`=8,eighths_current+1,0),
                eighths_best=GREATEST(eighths_best,eighths_current);
        END IF;
    END IF;
END$$

CREATE TRIGGER event_season_achievement_confirmation AFTER UPDATE ON event_games
FOR EACH ROW
BEGIN
    DECLARE current_season BIGINT;
    IF OLD.status <> 'confirmed' AND NEW.status = 'confirmed' THEN
        SELECT active_season_id INTO current_season FROM community_season_clock WHERE id = 1 FOR SHARE;
        IF current_season IS NOT NULL THEN
            INSERT INTO season_achievement_progress(season_id,user_id,wins_current,wins_best,eighths_current,eighths_best)
            SELECT current_season, r.user_id, g.`rank`=1, g.`rank`=1, g.`rank`=8, g.`rank`=8
            FROM event_game_results g
            JOIN event_table_seats s ON s.id=g.seat_id
            JOIN event_registrations r ON r.id=s.registration_id
            WHERE g.game_id=NEW.id AND g.state='confirmed' AND g.`rank` IS NOT NULL
            ORDER BY r.user_id
            ON DUPLICATE KEY UPDATE
                wins_current=IF(g.`rank`=1,wins_current+1,0),
                wins_best=GREATEST(wins_best,wins_current),
                eighths_current=IF(g.`rank`=8,eighths_current+1,0),
                eighths_best=GREATEST(eighths_best,eighths_current);
        END IF;
    END IF;
END$$
DELIMITER ;
