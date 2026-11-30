ALTER TABLE event_rule_templates
    ADD COLUMN owner_id bigint NULL,
    ADD CONSTRAINT event_templates_owner_fk FOREIGN KEY (owner_id) REFERENCES app_users(id);
