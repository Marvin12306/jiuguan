ALTER TABLE user_sessions ADD COLUMN surface varchar(12) NOT NULL DEFAULT 'player'
    CHECK (surface IN ('player','admin'));
