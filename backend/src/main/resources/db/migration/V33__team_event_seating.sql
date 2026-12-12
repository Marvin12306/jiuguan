CREATE TABLE event_seating_settings (
    event_id BIGINT NOT NULL PRIMARY KEY,
    mode VARCHAR(12) NOT NULL CHECK (mode IN ('random','free')),
    first_round_team_limit SMALLINT NULL CHECK (first_round_team_limit BETWEEN 1 AND 8),
    FOREIGN KEY (event_id) REFERENCES events(id)
) ENGINE=InnoDB;
