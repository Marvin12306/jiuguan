CREATE TABLE community_pool_donations (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    submitted_by BIGINT NOT NULL,
    amount_fen BIGINT NOT NULL CHECK (amount_fen > 0),
    public_anonymous BOOLEAN NOT NULL DEFAULT FALSE,
    note VARCHAR(500),
    request_key VARCHAR(100) NOT NULL,
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    confirmed_at DATETIME(6),
    confirmed_by BIGINT,
    UNIQUE KEY community_donation_request (submitted_by, request_key),
    FOREIGN KEY (submitted_by) REFERENCES app_users(id),
    FOREIGN KEY (confirmed_by) REFERENCES app_users(id)
);

CREATE TABLE community_pool_allocations (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    donation_id BIGINT NOT NULL,
    event_id BIGINT NOT NULL,
    amount_fen BIGINT NOT NULL CHECK (amount_fen > 0),
    request_key VARCHAR(100) NOT NULL,
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    created_by BIGINT NOT NULL,
    returned_at DATETIME(6),
    returned_by BIGINT,
    return_reason VARCHAR(1000),
    UNIQUE KEY community_allocation_request (donation_id, request_key),
    KEY community_allocations_event (event_id, returned_at),
    CONSTRAINT community_allocation_donation FOREIGN KEY (donation_id) REFERENCES community_pool_donations(id),
    CONSTRAINT community_allocation_event FOREIGN KEY (event_id) REFERENCES events(id),
    FOREIGN KEY (created_by) REFERENCES app_users(id),
    FOREIGN KEY (returned_by) REFERENCES app_users(id)
);

CREATE OR REPLACE VIEW event_prize_balances AS
SELECT e.id AS event_id,
    COALESCE(s.initial_fen, 0) AS initial_fen,
    COALESCE(s.additional_fen, 0) AS additional_fen,
    COALESCE(a.community_fen, 0) AS community_fen,
    COALESCE(s.initial_fen, 0) + COALESCE(s.additional_fen, 0) + COALESCE(a.community_fen, 0) AS pool_fen
FROM events e
LEFT JOIN (
    SELECT event_id,
           SUM(CASE WHEN kind = 'initial' THEN amount_fen ELSE 0 END) AS initial_fen,
           SUM(CASE WHEN kind = 'additional' THEN amount_fen ELSE 0 END) AS additional_fen
    FROM event_sponsorships WHERE status = 'confirmed' GROUP BY event_id
) s ON s.event_id = e.id
LEFT JOIN (
    SELECT event_id, SUM(amount_fen) AS community_fen
    FROM community_pool_allocations WHERE returned_at IS NULL GROUP BY event_id
) a ON a.event_id = e.id;
