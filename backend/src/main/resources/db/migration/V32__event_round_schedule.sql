CREATE TABLE event_round_schedule (
    event_id BIGINT NOT NULL,
    stage_no SMALLINT NOT NULL CHECK (stage_no BETWEEN 2 AND 32),
    starts_at DATETIME(6) NOT NULL,
    PRIMARY KEY (event_id, stage_no),
    CONSTRAINT event_round_schedule_event_fk FOREIGN KEY (event_id) REFERENCES events(id)
) ENGINE=InnoDB;
