-- 创建赛事时初始奖金可以申请从公共奖金池划拨。
-- 申请单独记一张表：确认前不动奖金池，确认时按到账先后从公共池划拨到赛事。
-- 运营自己创建赛事时直接划拨，不走申请。
CREATE TABLE community_pool_requests (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    event_id BIGINT NOT NULL,
    amount_fen BIGINT NOT NULL CHECK (amount_fen > 0),
    requested_by BIGINT NOT NULL,
    request_key VARCHAR(100) NOT NULL,
    status VARCHAR(16) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'confirmed', 'rejected')),
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    resolved_at DATETIME(6),
    resolved_by BIGINT,
    UNIQUE KEY community_pool_request_key (event_id, request_key),
    KEY community_pool_requests_status (status, id),
    KEY community_pool_requests_event (event_id, status),
    CONSTRAINT community_pool_request_event FOREIGN KEY (event_id) REFERENCES events(id),
    CONSTRAINT community_pool_request_requester FOREIGN KEY (requested_by) REFERENCES app_users(id),
    CONSTRAINT community_pool_request_resolver FOREIGN KEY (resolved_by) REFERENCES app_users(id),
    CHECK ((status = 'pending' AND resolved_at IS NULL AND resolved_by IS NULL)
        OR (status <> 'pending' AND resolved_at IS NOT NULL AND resolved_by IS NOT NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
