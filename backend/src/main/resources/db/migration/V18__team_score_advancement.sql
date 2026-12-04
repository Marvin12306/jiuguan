ALTER TABLE event_rule_templates ADD COLUMN advance_by_team_score boolean NOT NULL DEFAULT false;
ALTER TABLE events ADD COLUMN advance_by_team_score boolean NOT NULL DEFAULT false;

UPDATE event_rule_templates SET advance_by_team_score=true
WHERE teammates_together IS NOT NULL AND NOT single_table;

UPDATE events e
JOIN event_rule_versions v ON v.id=e.active_rule_version_id
JOIN event_rule_templates t ON t.id=v.template_id
SET e.advance_by_team_score=true
WHERE e.teammates_together IS NOT NULL AND NOT t.single_table;
