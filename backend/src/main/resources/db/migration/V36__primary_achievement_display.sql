ALTER TABLE app_users
    ADD COLUMN primary_achievement VARCHAR(24) NOT NULL DEFAULT 'wins'
        CHECK (primary_achievement IN ('wins','eighths'));
