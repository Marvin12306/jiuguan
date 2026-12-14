-- 仅用于模板预览和创建赛事时的默认人数，不改变已有赛事或模板判重规则。
ALTER TABLE event_rule_templates ADD COLUMN suggested_capacity SMALLINT NULL,
    ADD CONSTRAINT chk_template_suggested_capacity CHECK (suggested_capacity IS NULL OR
        (advance_totals IS NOT NULL AND suggested_capacity BETWEEN 16 AND 256 AND MOD(suggested_capacity, 8) = 0));

UPDATE event_rule_templates SET suggested_capacity = IF(code = 'rotation_cup', 16, 32)
WHERE owner_id IS NULL AND code IN ('rotation_cup','rotation_stars','rotation_masters','rotation_teams');
