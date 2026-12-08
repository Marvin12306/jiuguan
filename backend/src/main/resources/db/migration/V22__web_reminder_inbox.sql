CREATE TABLE web_reminder_inbox (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT NOT NULL,
    kind VARCHAR(8) NOT NULL,
    target_id BIGINT NOT NULL,
    title VARCHAR(160) NOT NULL,
    occurred_at DATETIME(6) NOT NULL,
    read_at DATETIME(6),
    UNIQUE KEY web_reminder_occurrence (user_id,kind,target_id,occurred_at),
    KEY web_reminder_inbox_order (user_id,occurred_at DESC,id DESC),
    FOREIGN KEY (user_id) REFERENCES app_users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
