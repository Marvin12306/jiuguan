CREATE TABLE player_achievement_progress (
    user_id BIGINT PRIMARY KEY,
    wins_current BIGINT NOT NULL DEFAULT 0,
    wins_best BIGINT NOT NULL DEFAULT 0,
    eighths_current BIGINT NOT NULL DEFAULT 0,
    eighths_best BIGINT NOT NULL DEFAULT 0,
    wins_level INT GENERATED ALWAYS AS (CASE WHEN wins_current >= 5 THEN 5 WHEN wins_current >= 3 THEN 3 WHEN wins_current >= 2 THEN 2 ELSE 0 END) STORED,
    eighths_level INT GENERATED ALWAYS AS (CASE WHEN eighths_current >= 5 THEN 5 WHEN eighths_current >= 3 THEN 3 WHEN eighths_current >= 2 THEN 2 ELSE 0 END) STORED,
    golden_driver BOOLEAN NOT NULL DEFAULT FALSE,
    FOREIGN KEY (user_id) REFERENCES app_users(id),
    CHECK (wins_current >= 0 AND wins_best >= wins_current AND eighths_current >= 0 AND eighths_best >= eighths_current)
);

CREATE TABLE player_achievement_reference_awards (
    user_id BIGINT NOT NULL,
    reference_game_id VARCHAR(100) COLLATE utf8mb4_0900_bin NOT NULL,
    PRIMARY KEY (user_id, reference_game_id),
    FOREIGN KEY (user_id) REFERENCES app_users(id)
);

CREATE TABLE player_achievement_reference_backfills (
    reference_game_id VARCHAR(100) COLLATE utf8mb4_0900_bin PRIMARY KEY
);

INSERT INTO player_achievement_progress(user_id, wins_current, wins_best, eighths_current, eighths_best)
WITH placements AS (
    SELECT p.user_id, p.`rank` AS placement, r.confirmed_at, 0 AS source_type, r.id AS match_id
    FROM car_round_players p JOIN car_rounds r ON r.id = p.round_id
    WHERE r.status = 'confirmed' AND p.excluded_at IS NULL AND p.`rank` IS NOT NULL
    UNION ALL
    SELECT registration.user_id, result.`rank`, game.confirmed_at, 1, game.id
    FROM event_games game
    JOIN event_game_results result ON result.game_id = game.id AND result.state = 'confirmed'
    JOIN event_table_seats seat ON seat.id = result.seat_id
    JOIN event_registrations registration ON registration.id = seat.registration_id
    WHERE game.status = 'confirmed'
), numbered AS (
    SELECT user_id, placement,
           ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY confirmed_at DESC, source_type DESC, match_id DESC) AS recent,
           ROW_NUMBER() OVER (PARTITION BY user_id, placement ORDER BY confirmed_at DESC, source_type DESC, match_id DESC) AS rank_recent
    FROM placements
), streaks AS (
    SELECT user_id, placement, MIN(recent) AS closest, COUNT(*) AS length
    FROM numbered WHERE placement IN (1, 8)
    GROUP BY user_id, placement, recent - rank_recent
)
SELECT user_id,
       MAX(CASE WHEN placement = 1 AND closest = 1 THEN length ELSE 0 END),
       MAX(CASE WHEN placement = 1 THEN length ELSE 0 END),
       MAX(CASE WHEN placement = 8 AND closest = 1 THEN length ELSE 0 END),
       MAX(CASE WHEN placement = 8 THEN length ELSE 0 END)
FROM streaks GROUP BY user_id;

INSERT INTO player_achievement_progress(user_id, golden_driver)
SELECT car.captain_id, TRUE
FROM car_sessions car
WHERE EXISTS (
    SELECT 1 FROM confirmed_car_history h WHERE h.car_id = car.id
    GROUP BY h.round_no HAVING COUNT(DISTINCT h.`rank`) = 8
)
GROUP BY car.captain_id HAVING COUNT(*) >= 10
ON DUPLICATE KEY UPDATE golden_driver = TRUE;
