ALTER TABLE event_wechat_reminders ADD updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
    ADD attempts INT NOT NULL DEFAULT 0, ADD uncertain BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE car_wechat_reminders ADD attempts INT NOT NULL DEFAULT 0, ADD uncertain BOOLEAN NOT NULL DEFAULT FALSE;
CREATE TABLE event_reserve_decisions (
    draw_id BIGINT NOT NULL, registration_id BIGINT NOT NULL, decision VARCHAR(12) NOT NULL,
    changed_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
    PRIMARY KEY(draw_id,registration_id), FOREIGN KEY(draw_id) REFERENCES event_draws(id),
    FOREIGN KEY(registration_id) REFERENCES event_registrations(id),
    CHECK(decision IN ('ready','declined'))
);
CREATE TABLE account_merge_consents (
 user_id BIGINT PRIMARY KEY, source_id BIGINT NOT NULL, target_id BIGINT NOT NULL,
 source_tag VARCHAR(100) NOT NULL,target_tag VARCHAR(100) NOT NULL, expires_at DATETIME(6) NOT NULL,
 FOREIGN KEY(user_id) REFERENCES app_users(id)
);
ALTER TABLE event_stages ADD review_mode BOOLEAN NOT NULL DEFAULT FALSE, ADD review_due BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE event_draws ADD reserve_opt_in BOOLEAN NOT NULL DEFAULT FALSE;

INSERT INTO event_rule_templates(code,version,title,regular_games,advance_totals,suggested_capacity,final_kind,final_games,single_table,source_url,team_mode,advance_by_team_score)
VALUES ('flexible_16_8',1,'弹性人数积分赛 · 16进8',2,'16,8',24,'fixed_games',3,0,'','individual',0);
