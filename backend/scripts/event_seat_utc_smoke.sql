-- Run on a migrated local MySQL test schema. All writes are session-local.
SET @old_zone = @@session.time_zone;
CREATE TEMPORARY TABLE utc_seats LIKE event_table_seats;
CREATE TEMPORARY TABLE utc_entries LIKE event_draw_entries;
CREATE TEMPORARY TABLE utc_draws LIKE event_draws;
CREATE TEMPORARY TABLE utc_assertions (test_name VARCHAR(96), ok INT NOT NULL CHECK (ok=1));
SET time_zone = '+08:00';
SET @start = UTC_TIMESTAMP(6);
INSERT INTO utc_draws (event_id, stage_id, rule_version_id, revision, request_key)
VALUES (1, 1, 1, 1, 'manual');
INSERT INTO utc_entries (draw_id,event_id,registration_id,game_id_snapshot,source)
VALUES (1,1,1,'test#1234','cutoff');
INSERT INTO utc_seats (draw_id,table_id,seat_no,registration_id) VALUES (1,1,1,1);
SET time_zone = '+00:00';
UPDATE utc_seats SET vacated_at=UTC_TIMESTAMP(6) WHERE registration_id=1;
SET time_zone = '-05:00';
INSERT INTO utc_seats (draw_id,table_id,seat_no,registration_id) VALUES (1,1,1,2);
INSERT INTO utc_assertions SELECT 'draw',created_at BETWEEN @start AND UTC_TIMESTAMP(6) FROM utc_draws;
INSERT INTO utc_assertions SELECT 'entry',captured_at BETWEEN @start AND UTC_TIMESTAMP(6) FROM utc_entries;
INSERT INTO utc_assertions SELECT 'initial seat',seated_at BETWEEN @start AND vacated_at FROM utc_seats WHERE registration_id=1;
INSERT INTO utc_assertions SELECT 'replacement',seated_at BETWEEN @start AND UTC_TIMESTAMP(6) FROM utc_seats WHERE registration_id=2;
INSERT INTO utc_assertions SELECT 'one active seat',COUNT(*)=1 FROM utc_seats WHERE vacated_at IS NULL;
SELECT * FROM utc_assertions;
SET time_zone = @old_zone;
DROP TEMPORARY TABLE utc_seats, utc_entries, utc_draws, utc_assertions;
