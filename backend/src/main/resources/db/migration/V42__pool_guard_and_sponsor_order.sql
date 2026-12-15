CREATE TABLE community_pool_guard (
    id TINYINT PRIMARY KEY CHECK (id=1)
) ENGINE=InnoDB;
INSERT INTO community_pool_guard VALUES (1);

CREATE VIEW community_sponsor_order AS
SELECT d.submitted_by AS user_id, SUM(d.amount_fen) AS amount_fen, COUNT(*) AS donation_count,
       ROW_NUMBER() OVER (ORDER BY SUM(d.amount_fen) DESC, MAX(d.confirmed_at), d.submitted_by) AS place
FROM community_pool_donations d JOIN app_users u ON u.id=d.submitted_by AND u.status='active'
WHERE d.confirmed_at IS NOT NULL AND d.public_anonymous=FALSE
GROUP BY d.submitted_by;
