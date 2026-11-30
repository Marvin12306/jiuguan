ALTER TABLE event_rule_templates
    ADD COLUMN check_threshold smallint NULL,
    ADD CONSTRAINT event_templates_check_format
        CHECK (check_threshold IS NULL OR (final_kind='fixed_games' AND final_games=5 AND check_threshold BETWEEN 1 AND 100));
