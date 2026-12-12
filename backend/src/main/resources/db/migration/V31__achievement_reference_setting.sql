CREATE TABLE player_achievement_reference_setting (
    id TINYINT PRIMARY KEY CHECK (id = 1),
    reference_game_id VARCHAR(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin NOT NULL
);
