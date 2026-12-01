ALTER TABLE events
    ADD COLUMN signup_opens_at datetime(6),
    ADD COLUMN team_mode varchar(12) NOT NULL DEFAULT 'individual',
    ADD COLUMN team_size smallint,
    ADD CHECK (signup_opens_at IS NULL OR signup_opens_at < signup_closes_at),
    ADD CHECK ((team_mode='individual' AND team_size IS NULL)
        OR (team_mode IN ('random','free') AND team_size IS NOT NULL
            AND team_size BETWEEN 2 AND 8 AND capacity>=2*team_size AND MOD(capacity,team_size)=0));

CREATE TABLE event_teams (
    id bigint NOT NULL AUTO_INCREMENT PRIMARY KEY,
    event_id bigint NOT NULL,
    name varchar(40) NOT NULL CHECK (TRIM(name) <> ''),
    UNIQUE (event_id,name),
    UNIQUE (id,event_id),
    FOREIGN KEY (event_id) REFERENCES events(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;

ALTER TABLE event_registrations ADD COLUMN team_id bigint,
    ADD CONSTRAINT event_registration_team_fk FOREIGN KEY (team_id,event_id) REFERENCES event_teams(id,event_id);
