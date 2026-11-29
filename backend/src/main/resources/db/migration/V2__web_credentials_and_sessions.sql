CREATE TABLE web_credentials (
    user_id bigint PRIMARY KEY,
    password_hash varchar(100) NOT NULL,
    FOREIGN KEY (user_id) REFERENCES app_users(id)
) ENGINE=InnoDB;

CREATE TABLE user_sessions (
    token_hash binary(32) PRIMARY KEY,
    user_id bigint NOT NULL,
    expires_at datetime(6) NOT NULL,
    INDEX user_sessions_expires_idx (expires_at),
    FOREIGN KEY (user_id) REFERENCES app_users(id)
) ENGINE=InnoDB;
