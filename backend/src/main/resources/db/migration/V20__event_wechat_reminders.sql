CREATE TABLE event_wechat_reminders (
    event_id bigint NOT NULL,
    user_id bigint NOT NULL,
    app_id varchar(128) NOT NULL,
    template_id varchar(128) NOT NULL,
    state varchar(16) NOT NULL DEFAULT 'pending',
    PRIMARY KEY (event_id,user_id,app_id,template_id),
    INDEX event_wechat_reminders_state (state,event_id),
    FOREIGN KEY (event_id) REFERENCES events(id),
    FOREIGN KEY (user_id) REFERENCES app_users(id),
    CHECK (state IN ('pending','sending','sent','failed','expired'))
) ENGINE=InnoDB;
