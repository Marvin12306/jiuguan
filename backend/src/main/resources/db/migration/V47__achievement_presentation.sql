-- Independent of the equipped badges. Hiding a profile must not unequip it.
CREATE TABLE player_achievement_presentation (
    user_id BIGINT PRIMARY KEY,
    is_visible BOOLEAN NOT NULL DEFAULT TRUE,
    primary_visible BOOLEAN NOT NULL DEFAULT TRUE,
    background VARCHAR(24) NOT NULL DEFAULT 'auto',
    FOREIGN KEY (user_id) REFERENCES app_users(id) ON DELETE CASCADE
);
