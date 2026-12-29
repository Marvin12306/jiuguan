-- Finished seasons predate the 24-hour rule. Freeze the active rule on future cutovers,
-- even if there were no additional games between the upgrade and the season closing.
ALTER TABLE crown_season ADD COLUMN archived_rules_version INT NOT NULL DEFAULT 1;
