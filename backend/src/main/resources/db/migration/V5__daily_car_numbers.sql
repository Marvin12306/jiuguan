CREATE TABLE car_daily_sequences (
    car_date date NOT NULL PRIMARY KEY,
    last_number bigint NOT NULL CHECK (last_number > 0)
) ENGINE=InnoDB;

CREATE INDEX car_sessions_created_at_idx ON car_sessions(created_at);
