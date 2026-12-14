ALTER TABLE event_rule_templates
    ADD COLUMN advance_totals VARCHAR(128) NULL,
    ADD CONSTRAINT chk_advance_scope CHECK (advance_totals IS NULL OR
        (single_table = 0 AND advance_per_table IS NULL AND advance_totals <> ''));

ALTER TABLE event_stages ADD COLUMN advance_total SMALLINT NULL
    CHECK (advance_total BETWEEN 8 AND 248);
