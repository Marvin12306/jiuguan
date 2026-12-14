ALTER TABLE event_game_results ADD COLUMN score_version BIGINT NOT NULL DEFAULT 0;
ALTER TABLE event_stage_standings ADD COLUMN overall_place SMALLINT NULL CHECK (overall_place BETWEEN 1 AND 256);
