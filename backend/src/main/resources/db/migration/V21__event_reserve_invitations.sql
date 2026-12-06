CREATE TABLE event_reserve_invitations (
    id bigint NOT NULL AUTO_INCREMENT PRIMARY KEY,
    event_id bigint NOT NULL,
    user_id bigint NOT NULL,
    invited_by bigint NOT NULL,
    status varchar(12) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','declined')),
    created_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    UNIQUE (event_id,user_id),
    INDEX event_reserve_invitations_inbox (user_id,created_at),
    FOREIGN KEY (event_id) REFERENCES events(id),
    FOREIGN KEY (user_id) REFERENCES app_users(id),
    FOREIGN KEY (invited_by) REFERENCES app_users(id)
) ENGINE=InnoDB;
