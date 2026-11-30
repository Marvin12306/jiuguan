ALTER TABLE car_sessions
    ADD COLUMN recruitment_activity_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6);

UPDATE car_sessions car
LEFT JOIN (
    SELECT car_id, MAX(GREATEST(joined_at, COALESCE(left_at, joined_at))) AS last_change
    FROM car_members GROUP BY car_id
) members ON members.car_id=car.id
LEFT JOIN (
    SELECT car_id, MAX(occurred_at) AS last_reopen FROM audit_events
    WHERE action='car.reopened' AND car_id IS NOT NULL GROUP BY car_id
) history ON history.car_id=car.id
SET car.recruitment_activity_at=GREATEST(car.created_at,
    COALESCE(members.last_change, car.created_at), COALESCE(history.last_reopen, car.created_at));

CREATE INDEX car_sessions_recruitment_activity_idx ON car_sessions (status, recruitment_activity_at, id);
