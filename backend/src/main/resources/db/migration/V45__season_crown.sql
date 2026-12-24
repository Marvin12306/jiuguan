-- No automatic activation. Enable only after all settlement writers have upgraded.
CREATE TABLE crown_season (
    season_id BIGINT PRIMARY KEY,
    enabled_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    last_seq BIGINT NOT NULL DEFAULT 0,
    holder_id BIGINT NULL, last_played_at DATETIME(6), defenses INT NOT NULL DEFAULT 0,
    FOREIGN KEY (season_id) REFERENCES community_seasons(id)
);
CREATE TABLE crown_game (
    season_id BIGINT NOT NULL, seq BIGINT NOT NULL, settled_at DATETIME(6) NOT NULL,
    source_kind ENUM('car','event') NOT NULL, source_id BIGINT NOT NULL,
    revision INT NOT NULL DEFAULT 1, rules_version INT NOT NULL DEFAULT 1,
    voided BOOLEAN NOT NULL DEFAULT FALSE,
    PRIMARY KEY(season_id,seq), UNIQUE(source_kind,source_id),
    FOREIGN KEY(season_id) REFERENCES crown_season(season_id)
);
CREATE TABLE crown_game_place (
    season_id BIGINT NOT NULL, seq BIGINT NOT NULL, revision INT NOT NULL,
    user_id BIGINT NOT NULL, rank_no TINYINT NOT NULL CHECK(rank_no BETWEEN 1 AND 8),
    PRIMARY KEY(season_id,seq,revision,user_id), UNIQUE(season_id,seq,revision,rank_no),
    INDEX(user_id,season_id), FOREIGN KEY(season_id,seq) REFERENCES crown_game(season_id,seq)
);
CREATE TABLE crown_progress (
    season_id BIGINT NOT NULL, user_id BIGINT NOT NULL, state_json JSON NOT NULL,
    PRIMARY KEY(season_id,user_id), INDEX(user_id,season_id),
    FOREIGN KEY(season_id) REFERENCES crown_season(season_id)
);
CREATE TABLE crown_change (
    season_id BIGINT NOT NULL, seq BIGINT NOT NULL, step TINYINT NOT NULL,
    kind ENUM('CLAIM','TRANSFER','DEFEND','EXPIRE') NOT NULL,
    previous_id BIGINT, holder_id BIGINT, occurred_at DATETIME(6) NOT NULL, defenses INT NOT NULL,
    PRIMARY KEY(season_id,seq,step), FOREIGN KEY(season_id,seq) REFERENCES crown_game(season_id,seq)
);
CREATE TABLE crown_display (
    user_id BIGINT PRIMARY KEY, hide_crown BOOLEAN NOT NULL DEFAULT FALSE,
    main_key VARCHAR(24), extras VARCHAR(80) NOT NULL DEFAULT '',
    FOREIGN KEY(user_id) REFERENCES app_users(id)
);
