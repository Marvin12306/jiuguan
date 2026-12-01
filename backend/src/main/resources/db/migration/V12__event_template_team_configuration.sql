ALTER TABLE event_rule_templates
    ADD COLUMN team_mode varchar(12) NOT NULL DEFAULT 'individual',
    ADD COLUMN team_size smallint,
    ADD CHECK ((team_mode='individual' AND team_size IS NULL)
        OR (team_mode IN ('random','free') AND team_size IS NOT NULL AND team_size BETWEEN 2 AND 8
            AND (NOT single_table OR team_size IN (2,4))));
