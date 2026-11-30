CREATE TABLE car_wechat_reminders (
    car_id bigint NOT NULL,
    user_id bigint NOT NULL,
    app_id varchar(128) NOT NULL,
    template_id varchar(128) NOT NULL,
    state varchar(16) NOT NULL DEFAULT 'pending',
    send_at datetime(6) NOT NULL,
    updated_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
    PRIMARY KEY (car_id,user_id,app_id,template_id),
    INDEX car_wechat_reminders_due (state,send_at),
    FOREIGN KEY (car_id) REFERENCES car_sessions(id),
    FOREIGN KEY (user_id) REFERENCES app_users(id),
    CHECK (state IN ('pending','sending','sent','failed','expired'))
) ENGINE=InnoDB;
