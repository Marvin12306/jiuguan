-- MySQL 8.4 LTS · 酒馆战棋一期空库基线
-- 先选定空数据库。应用连接也应将会话时区设为 UTC。
-- MySQL DDL 会隐式提交，请勿将本脚本当作可整体回滚的迁移。
-- 条件唯一键使用可空的生成列，历史记录生成 NULL。
SET NAMES utf8mb4 COLLATE utf8mb4_0900_bin;
SET time_zone = '+00:00';

CREATE TABLE app_users (
    id bigint NOT NULL AUTO_INCREMENT PRIMARY KEY,
    display_name varchar(120) NOT NULL CHECK (TRIM(display_name) <> ''),
    game_id varchar(100) CHECK (game_id IS NULL OR REGEXP_LIKE(game_id, '^[^#[:space:]][^#]*#[0-9]+$', 'c')),
    status varchar(24) NOT NULL DEFAULT 'active' CHECK (status IN ('active','restricted','closed')),
    is_platform_admin boolean NOT NULL DEFAULT false,
    created_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    updated_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
    active_game_id varchar(100) GENERATED ALWAYS AS (CASE WHEN status <> 'closed' THEN LOWER(game_id) END) VIRTUAL,
    UNIQUE KEY app_users_active_game_id_uq (active_game_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;

CREATE TABLE auth_identities (
    id bigint NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id bigint NOT NULL,
    provider varchar(24) NOT NULL CHECK (provider IN ('web','wechat_mini')),
    provider_scope varchar(128) NOT NULL,
    provider_subject varchar(191) NOT NULL,
    created_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    UNIQUE (provider, provider_scope, provider_subject),
    UNIQUE (user_id, provider, provider_scope),
    FOREIGN KEY (user_id) REFERENCES app_users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;

CREATE TABLE private_files (
    id bigint NOT NULL AUTO_INCREMENT PRIMARY KEY,
    uploader_id bigint NOT NULL,
    object_key varchar(512) NOT NULL UNIQUE,
    purpose varchar(24) NOT NULL CHECK (purpose IN ('game_result','sponsorship','reward','appeal')),
    content_type varchar(100) NOT NULL,
    byte_size bigint NOT NULL CHECK (byte_size > 0),
    created_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    FOREIGN KEY (uploader_id) REFERENCES app_users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;

CREATE TABLE car_sessions (
    id bigint NOT NULL AUTO_INCREMENT PRIMARY KEY,
    captain_id bigint NOT NULL,
    title varchar(160) NOT NULL CHECK (TRIM(title) <> ''),
    notes text NOT NULL DEFAULT (''),
    voice_preference varchar(16) NOT NULL DEFAULT 'any'
        CHECK (voice_preference IN ('any','preferred','off')),
    starts_at datetime(6),
    capacity smallint NOT NULL CHECK (capacity BETWEEN 2 AND 8),
    status varchar(24) NOT NULL DEFAULT 'recruiting'
        CHECK (status IN ('recruiting','locked','disbanded','cancelled')),
    created_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    closed_at datetime(6),
    CHECK ((status IN ('disbanded','cancelled')) = (closed_at IS NOT NULL)),
    FOREIGN KEY (captain_id) REFERENCES app_users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
CREATE INDEX car_sessions_hall_idx ON car_sessions (status, starts_at, id);

CREATE TABLE car_invitations (
    id bigint NOT NULL AUTO_INCREMENT PRIMARY KEY,
    car_id bigint NOT NULL,
    inviter_id bigint NOT NULL,
    invitee_id bigint NOT NULL,
    status varchar(24) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending','accepted','declined','revoked','expired')),
    created_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    resolved_at datetime(6),
    pending_invitee_id bigint GENERATED ALWAYS AS (CASE WHEN status = 'pending' THEN invitee_id END) VIRTUAL,
    UNIQUE KEY car_invitations_pending_uq (car_id, pending_invitee_id),
    CHECK (inviter_id <> invitee_id),
    CHECK ((status = 'pending') = (resolved_at IS NULL)),
    FOREIGN KEY (car_id) REFERENCES car_sessions(id),
    FOREIGN KEY (inviter_id) REFERENCES app_users(id),
    FOREIGN KEY (invitee_id) REFERENCES app_users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;

CREATE INDEX car_invitations_inbox_idx ON car_invitations (invitee_id, status, created_at DESC);

CREATE TABLE car_members (
    id bigint NOT NULL AUTO_INCREMENT PRIMARY KEY,
    car_id bigint NOT NULL,
    user_id bigint NOT NULL,
    joined_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    left_at datetime(6),
    removal_kind varchar(16) CHECK (removal_kind IN ('voluntary','removed')),
    removed_by bigint,
    active_user_id bigint GENERATED ALWAYS AS (CASE WHEN left_at IS NULL THEN user_id END) VIRTUAL,
    UNIQUE KEY car_members_active_uq (car_id, active_user_id),
    UNIQUE (id, car_id, user_id),
    CHECK ((left_at IS NULL) = (removal_kind IS NULL)),
    CHECK (NOT (removal_kind <=> 'removed') OR removed_by IS NOT NULL),
    CHECK (left_at IS NULL OR left_at >= joined_at),
    FOREIGN KEY (car_id) REFERENCES car_sessions(id),
    FOREIGN KEY (user_id) REFERENCES app_users(id),
    FOREIGN KEY (removed_by) REFERENCES app_users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;

CREATE INDEX car_members_by_user_idx ON car_members (user_id, joined_at DESC);

CREATE TABLE car_rounds (
    id bigint NOT NULL AUTO_INCREMENT PRIMARY KEY,
    car_id bigint NOT NULL,
    round_no integer NOT NULL CHECK (round_no >= 1),
    status varchar(24) NOT NULL DEFAULT 'open' CHECK (status IN ('open','confirmed','void')),
    opened_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    confirmed_at datetime(6),
    confirmed_by bigint,
    open_car_id bigint GENERATED ALWAYS AS (CASE WHEN status = 'open' THEN car_id END) VIRTUAL,
    UNIQUE KEY car_rounds_one_open_uq (open_car_id),
    UNIQUE (car_id, round_no),
    UNIQUE (id, car_id),
    CHECK ((status = 'confirmed' AND confirmed_at IS NOT NULL AND confirmed_by IS NOT NULL)
        OR (status <> 'confirmed' AND confirmed_at IS NULL AND confirmed_by IS NULL)),
    FOREIGN KEY (car_id) REFERENCES car_sessions(id),
    FOREIGN KEY (confirmed_by) REFERENCES app_users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;

CREATE TABLE car_round_players (
    round_id bigint NOT NULL,
    car_id bigint NOT NULL,
    membership_id bigint NOT NULL,
    user_id bigint NOT NULL,
    game_id_snapshot varchar(100) NOT NULL,
    excluded_at datetime(6),
    `rank` smallint CHECK (`rank` BETWEEN 1 AND 8),
    screenshot_file_id bigint,
    reported_by bigint,
    reported_at datetime(6),
    points smallint GENERATED ALWAYS AS (9 - `rank`) STORED,
    PRIMARY KEY (round_id, user_id),
    FOREIGN KEY (round_id, car_id) REFERENCES car_rounds(id, car_id),
    FOREIGN KEY (membership_id, car_id, user_id) REFERENCES car_members(id, car_id, user_id),
    CHECK ((`rank` IS NULL AND reported_by IS NULL AND reported_at IS NULL AND screenshot_file_id IS NULL)
        OR (`rank` IS NOT NULL AND reported_by IS NOT NULL AND reported_at IS NOT NULL)),
    FOREIGN KEY (screenshot_file_id) REFERENCES private_files(id),
    FOREIGN KEY (reported_by) REFERENCES app_users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
CREATE INDEX car_round_players_history_idx ON car_round_players (user_id, round_id DESC);

CREATE TABLE event_rule_templates (
    id smallint NOT NULL AUTO_INCREMENT PRIMARY KEY,
    code varchar(48) NOT NULL,
    version integer NOT NULL CHECK (version >= 1),
    title varchar(160) NOT NULL,
    regular_games smallint NOT NULL CHECK (regular_games >= 1),
    advance_per_table smallint CHECK (advance_per_table BETWEEN 1 AND 7),
    final_kind varchar(24) NOT NULL CHECK (final_kind IN ('fixed_games','points_threshold')),
    final_games smallint CHECK (final_games >= 1),
    final_threshold smallint CHECK (final_threshold >= 1),
    single_table boolean NOT NULL DEFAULT false,
    source_url varchar(1024) NOT NULL,
    UNIQUE (code, version),
    CHECK ((final_kind = 'fixed_games' AND final_games IS NOT NULL AND final_threshold IS NULL)
        OR (final_kind = 'points_threshold' AND final_threshold IS NOT NULL AND final_games IS NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;

INSERT INTO event_rule_templates
    (code,version,title,regular_games,advance_per_table,final_kind,final_games,final_threshold,single_table,source_url)
VALUES
    ('golden_open',1,'黄金公开赛式',3,4,'points_threshold',NULL,20,false,
        'https://hs.res.netease.com/images/20241024/1729740741190_9549ff7c05.pdf'),
    ('dorm_heroes',1,'宿舍英雄式',2,4,'fixed_games',3,NULL,false,
        'https://hs.blizzard.cn/new/20250327/41122_1223045.html'),
    ('community_single_table',1,'社群单桌赛',3,NULL,'fixed_games',3,NULL,true,
        'https://hs.blizzard.cn/news/20241017/40863_1187608.html');

CREATE TABLE events (
    id bigint NOT NULL AUTO_INCREMENT PRIMARY KEY,
    organizer_id bigint NOT NULL,
    title varchar(160) NOT NULL CHECK (TRIM(title) <> ''),
    capacity integer NOT NULL CHECK (capacity >= 2),
    signup_closes_at datetime(6) NOT NULL,
    starts_at datetime(6) NOT NULL,
    status varchar(24) NOT NULL DEFAULT 'draft'
        CHECK (status IN ('draft','registration_open','draw_pending','draw_blocked','drawn',
                          'running','results_public','completed','cancelled')),
    active_rule_version_id bigint,
    signup_locked_at datetime(6),
    prize_locked_at datetime(6),
    created_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    CHECK (signup_closes_at < starts_at),
    CHECK (status IN ('draft','cancelled') OR active_rule_version_id IS NOT NULL),
    FOREIGN KEY (organizer_id) REFERENCES app_users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
CREATE INDEX events_hall_idx ON events (status, starts_at, id);
CREATE INDEX events_due_draw_idx ON events (status, signup_closes_at, id);
CREATE INDEX events_by_organizer_idx ON events (organizer_id, created_at DESC);

CREATE TABLE event_rule_versions (
    id bigint NOT NULL AUTO_INCREMENT PRIMARY KEY,
    event_id bigint NOT NULL,
    template_id smallint NOT NULL,
    version integer NOT NULL CHECK (version >= 1),
    published_by bigint NOT NULL,
    published_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    instructions text NOT NULL CHECK (TRIM(instructions) <> ''),
    rules json NOT NULL CHECK (JSON_TYPE(rules) = 'OBJECT'),
    UNIQUE (event_id, version),
    UNIQUE (id, event_id),
    FOREIGN KEY (event_id) REFERENCES events(id),
    FOREIGN KEY (published_by) REFERENCES app_users(id),
    FOREIGN KEY (template_id) REFERENCES event_rule_templates(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
ALTER TABLE events ADD CONSTRAINT events_rule_version_fk
    FOREIGN KEY (active_rule_version_id, id) REFERENCES event_rule_versions(id, event_id);

CREATE TABLE event_registrations (
    id bigint NOT NULL AUTO_INCREMENT PRIMARY KEY,
    event_id bigint NOT NULL,
    user_id bigint NOT NULL,
    status varchar(24) NOT NULL DEFAULT 'confirmed'
        CHECK (status IN ('confirmed','waitlisted','withdrawn','removed')),
    applied_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    confirmed_at datetime(6),
    UNIQUE (event_id, user_id),
    UNIQUE (id, event_id),
    CHECK ((status <> 'confirmed') OR confirmed_at IS NOT NULL),
    FOREIGN KEY (event_id) REFERENCES events(id),
    FOREIGN KEY (user_id) REFERENCES app_users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
CREATE INDEX event_registrations_queue_idx ON event_registrations (event_id, status, applied_at, id);
CREATE INDEX event_registrations_user_idx ON event_registrations (user_id, applied_at DESC);

CREATE TABLE event_stages (
    id bigint NOT NULL AUTO_INCREMENT PRIMARY KEY,
    event_id bigint NOT NULL,
    rule_version_id bigint NOT NULL,
    stage_no integer NOT NULL CHECK (stage_no >= 1),
    kind varchar(24) NOT NULL CHECK (kind IN ('qualifier','final')),
    status varchar(24) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending','drawn','running','completed','void')),
    game_limit smallint CHECK (game_limit >= 1),
    points_threshold smallint CHECK (points_threshold >= 1),
    UNIQUE (event_id, stage_no),
    UNIQUE (id, event_id),
    UNIQUE (id, event_id, rule_version_id),
    FOREIGN KEY (rule_version_id, event_id) REFERENCES event_rule_versions(id, event_id),
    CHECK (((game_limit IS NOT NULL) + (points_threshold IS NOT NULL)) = 1),
    CHECK (kind = 'final' OR game_limit IS NOT NULL),
    FOREIGN KEY (event_id) REFERENCES events(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;

CREATE TABLE event_draws (
    id bigint NOT NULL AUTO_INCREMENT PRIMARY KEY,
    event_id bigint NOT NULL,
    stage_id bigint NOT NULL,
    rule_version_id bigint NOT NULL,
    revision integer NOT NULL CHECK (revision >= 1),
    status varchar(24) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending','blocked','published','superseded')),
    request_key varchar(191) NOT NULL,
    algorithm_version varchar(64),
    random_seed varchar(128),
    reason text,
    requested_by bigint,
    created_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    published_at datetime(6),
    published_stage_id bigint GENERATED ALWAYS AS (CASE WHEN status = 'published' THEN stage_id END) VIRTUAL,
    UNIQUE KEY event_draws_current_uq (published_stage_id),
    UNIQUE (stage_id, revision),
    UNIQUE (event_id, request_key),
    UNIQUE (id, event_id),
    FOREIGN KEY (stage_id, event_id, rule_version_id)
        REFERENCES event_stages(id, event_id, rule_version_id),
    CHECK (revision = 1 OR nullif(TRIM(reason), '') IS NOT NULL),
    CHECK (status NOT IN ('published','superseded') OR
        (published_at IS NOT NULL AND algorithm_version IS NOT NULL AND random_seed IS NOT NULL)),
    FOREIGN KEY (requested_by) REFERENCES app_users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;

CREATE TABLE event_draw_entries (
    draw_id bigint NOT NULL,
    event_id bigint NOT NULL,
    registration_id bigint NOT NULL,
    game_id_snapshot varchar(100) NOT NULL,
    source varchar(24) NOT NULL CHECK (source IN ('cutoff','advanced','replacement')),
    captured_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    PRIMARY KEY (draw_id, registration_id),
    FOREIGN KEY (draw_id, event_id) REFERENCES event_draws(id, event_id),
    FOREIGN KEY (registration_id, event_id) REFERENCES event_registrations(id, event_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;

CREATE TABLE event_tables (
    id bigint NOT NULL AUTO_INCREMENT PRIMARY KEY,
    draw_id bigint NOT NULL,
    table_no integer NOT NULL CHECK (table_no >= 1),
    expected_players smallint NOT NULL CHECK (expected_players BETWEEN 2 AND 8),
    advance_count smallint NOT NULL DEFAULT 0 CHECK (advance_count BETWEEN 0 AND 7),
    UNIQUE (draw_id, table_no),
    UNIQUE (id, draw_id),
    CHECK (advance_count < expected_players),
    FOREIGN KEY (draw_id) REFERENCES event_draws(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;

CREATE TABLE event_table_seats (
    id bigint NOT NULL AUTO_INCREMENT PRIMARY KEY,
    draw_id bigint NOT NULL,
    table_id bigint NOT NULL,
    seat_no smallint NOT NULL CHECK (seat_no BETWEEN 1 AND 8),
    registration_id bigint NOT NULL,
    seated_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    vacated_at datetime(6),
    active_seat_no smallint GENERATED ALWAYS AS (CASE WHEN vacated_at IS NULL THEN seat_no END) VIRTUAL,
    active_registration_id bigint GENERATED ALWAYS AS (CASE WHEN vacated_at IS NULL THEN registration_id END) VIRTUAL,
    UNIQUE KEY event_seats_active_player_uq (draw_id, active_registration_id),
    UNIQUE KEY event_seats_active_slot_uq (table_id, active_seat_no),
    UNIQUE (id, table_id),
    FOREIGN KEY (table_id, draw_id) REFERENCES event_tables(id, draw_id),
    FOREIGN KEY (draw_id, registration_id) REFERENCES event_draw_entries(draw_id, registration_id),
    CHECK (vacated_at IS NULL OR vacated_at >= seated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;

CREATE TABLE event_games (
    id bigint NOT NULL AUTO_INCREMENT PRIMARY KEY,
    table_id bigint NOT NULL,
    game_no integer NOT NULL CHECK (game_no >= 1),
    attempt_no integer NOT NULL DEFAULT 1 CHECK (attempt_no >= 1),
    status varchar(24) NOT NULL DEFAULT 'open' CHECK (status IN ('open','confirmed','void')),
    confirmed_by bigint,
    confirmed_at datetime(6),
    created_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    effective_game_no integer GENERATED ALWAYS AS (CASE WHEN status <> 'void' THEN game_no END) VIRTUAL,
    UNIQUE KEY event_games_effective_uq (table_id, effective_game_no),
    UNIQUE (table_id, game_no, attempt_no),
    UNIQUE (id, table_id),
    CHECK ((status = 'confirmed' AND confirmed_by IS NOT NULL AND confirmed_at IS NOT NULL)
        OR status <> 'confirmed'),
    FOREIGN KEY (table_id) REFERENCES event_tables(id),
    FOREIGN KEY (confirmed_by) REFERENCES app_users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;

CREATE TABLE event_game_results (
    game_id bigint NOT NULL,
    table_id bigint NOT NULL,
    seat_id bigint NOT NULL,
    state varchar(24) NOT NULL DEFAULT 'missing'
        CHECK (state IN ('missing','submitted','confirmed','absent','withdrawn','disqualified')),
    `rank` smallint CHECK (`rank` BETWEEN 1 AND 8),
    points smallint GENERATED ALWAYS AS (
        CASE WHEN `rank` = 1 THEN 9 WHEN `rank` IS NOT NULL THEN 9 - `rank` END
    ) STORED,
    screenshot_file_id bigint,
    reported_by bigint,
    reported_at datetime(6),
    confirmed_rank smallint GENERATED ALWAYS AS (CASE WHEN state = 'confirmed' THEN `rank` END) VIRTUAL,
    UNIQUE KEY event_game_confirmed_rank_uq (game_id, confirmed_rank),
    PRIMARY KEY (game_id, seat_id),
    FOREIGN KEY (game_id, table_id) REFERENCES event_games(id, table_id),
    FOREIGN KEY (seat_id, table_id) REFERENCES event_table_seats(id, table_id),
    CHECK ((state IN ('submitted','confirmed')) = (`rank` IS NOT NULL)),
    CHECK (state = 'missing' OR (reported_by IS NOT NULL AND reported_at IS NOT NULL)),
    FOREIGN KEY (screenshot_file_id) REFERENCES private_files(id),
    FOREIGN KEY (reported_by) REFERENCES app_users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;

CREATE TABLE event_stage_standings (
    id bigint NOT NULL AUTO_INCREMENT PRIMARY KEY,
    event_id bigint NOT NULL,
    stage_id bigint NOT NULL,
    registration_id bigint NOT NULL,
    score_revision integer NOT NULL CHECK (score_revision >= 1),
    table_place smallint CHECK (table_place BETWEEN 1 AND 8),
    stage_points integer NOT NULL CHECK (stage_points >= 0),
    ordered_ranks json NOT NULL DEFAULT (JSON_ARRAY()) CHECK (JSON_TYPE(ordered_ranks) = 'ARRAY'),
    last_game_rank smallint CHECK (last_game_rank BETWEEN 1 AND 8),
    tie_break_note text,
    advanced boolean NOT NULL DEFAULT false,
    confirmed_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    UNIQUE (stage_id, registration_id, score_revision),
    FOREIGN KEY (stage_id, event_id) REFERENCES event_stages(id, event_id),
    FOREIGN KEY (registration_id, event_id) REFERENCES event_registrations(id, event_id),
    CHECK (NOT advanced OR table_place IS NOT NULL)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;

CREATE TABLE event_final_results (
    id bigint NOT NULL AUTO_INCREMENT PRIMARY KEY,
    event_id bigint NOT NULL,
    registration_id bigint NOT NULL,
    result_revision integer NOT NULL CHECK (result_revision >= 1),
    final_rank integer CHECK (final_rank >= 1),
    points integer NOT NULL CHECK (points >= 0),
    outcome varchar(24) NOT NULL CHECK (outcome IN ('ranked','eliminated','absent','withdrawn','disqualified')),
    tie_break_note text,
    confirmed_by bigint NOT NULL,
    published_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    UNIQUE (event_id, registration_id, result_revision),
    UNIQUE (event_id, result_revision, final_rank),
    UNIQUE (id, event_id),
    FOREIGN KEY (registration_id, event_id) REFERENCES event_registrations(id, event_id),
    CHECK ((outcome = 'ranked') = (final_rank IS NOT NULL)),
    FOREIGN KEY (confirmed_by) REFERENCES app_users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;

CREATE TABLE event_sponsorships (
    id bigint NOT NULL AUTO_INCREMENT PRIMARY KEY,
    event_id bigint NOT NULL,
    kind varchar(24) NOT NULL CHECK (kind IN ('initial','additional')),
    submitted_by bigint NOT NULL,
    sponsor_label varchar(160),
    public_anonymous boolean NOT NULL DEFAULT false,
    amount_fen bigint NOT NULL CHECK (amount_fen > 0),
    status varchar(24) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending','confirmed','rejected','refunded')),
    request_key varchar(191) NOT NULL,
    note text,
    receipt_file_id bigint,
    created_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    confirmed_by bigint,
    confirmed_at datetime(6),
    refunded_by bigint,
    refunded_at datetime(6),
    initial_event_id bigint GENERATED ALWAYS AS (CASE WHEN kind = 'initial' THEN event_id END) VIRTUAL,
    UNIQUE KEY event_sponsorships_initial_uq (initial_event_id),
    UNIQUE (event_id, submitted_by, request_key),
    CHECK ((status IN ('confirmed','refunded') AND confirmed_by IS NOT NULL AND confirmed_at IS NOT NULL)
        OR (status IN ('pending','rejected') AND confirmed_by IS NULL AND confirmed_at IS NULL)),
    CHECK ((status = 'refunded' AND refunded_by IS NOT NULL AND refunded_at IS NOT NULL)
        OR (status <> 'refunded' AND refunded_by IS NULL AND refunded_at IS NULL)),
    CHECK (refunded_at IS NULL OR refunded_at >= confirmed_at),
    FOREIGN KEY (event_id) REFERENCES events(id),
    FOREIGN KEY (submitted_by) REFERENCES app_users(id),
    FOREIGN KEY (receipt_file_id) REFERENCES private_files(id),
    FOREIGN KEY (confirmed_by) REFERENCES app_users(id),
    FOREIGN KEY (refunded_by) REFERENCES app_users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;

CREATE INDEX event_sponsorships_pool_idx ON event_sponsorships (event_id, status);
CREATE INDEX event_sponsorships_submitter_idx ON event_sponsorships (submitted_by, created_at DESC);

CREATE VIEW event_prize_balances AS
SELECT e.id AS event_id,
    COALESCE(SUM(CASE WHEN s.kind = 'initial' AND s.status = 'confirmed' THEN s.amount_fen ELSE 0 END), 0) AS initial_fen,
    COALESCE(SUM(CASE WHEN s.kind = 'additional' AND s.status = 'confirmed' THEN s.amount_fen ELSE 0 END), 0) AS additional_fen,
    COALESCE(SUM(CASE WHEN s.status = 'confirmed' THEN s.amount_fen ELSE 0 END), 0) AS pool_fen
FROM events e LEFT JOIN event_sponsorships s ON e.id = s.event_id
GROUP BY e.id;

CREATE TABLE event_prize_items (
    id bigint NOT NULL AUTO_INCREMENT PRIMARY KEY,
    event_id bigint NOT NULL,
    final_rank integer NOT NULL CHECK (final_rank >= 1),
    kind varchar(24) NOT NULL CHECK (kind IN ('cash','goods')),
    amount_fen bigint CHECK (amount_fen > 0),
    goods_name varchar(160) CHECK (TRIM(goods_name) <> ''),
    quantity integer CHECK (quantity >= 1),
    sponsor_label varchar(160),
    cash_final_rank integer GENERATED ALWAYS AS (CASE WHEN kind = 'cash' THEN final_rank END) VIRTUAL,
    UNIQUE KEY event_prize_cash_rank_uq (event_id, cash_final_rank),
    UNIQUE (id, event_id),
    CHECK ((kind = 'cash' AND amount_fen IS NOT NULL AND goods_name IS NULL AND quantity IS NULL)
        OR (kind = 'goods' AND amount_fen IS NULL AND goods_name IS NOT NULL AND quantity IS NOT NULL)),
    FOREIGN KEY (event_id) REFERENCES events(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;

CREATE TABLE event_reward_records (
    id bigint NOT NULL AUTO_INCREMENT PRIMARY KEY,
    event_id bigint NOT NULL,
    prize_item_id bigint NOT NULL,
    final_result_id bigint NOT NULL,
    status varchar(24) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','issued','exception','void')),
    issued_at datetime(6),
    recorded_by bigint,
    receipt_file_id bigint,
    note text,
    created_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    current_prize_item_id bigint GENERATED ALWAYS AS (CASE WHEN status <> 'void' THEN prize_item_id END) VIRTUAL,
    UNIQUE KEY event_reward_current_item_uq (current_prize_item_id),
    UNIQUE (prize_item_id, final_result_id),
    FOREIGN KEY (prize_item_id, event_id) REFERENCES event_prize_items(id, event_id),
    FOREIGN KEY (final_result_id, event_id) REFERENCES event_final_results(id, event_id),
    CHECK (status <> 'issued' OR (issued_at IS NOT NULL AND recorded_by IS NOT NULL)),
    FOREIGN KEY (recorded_by) REFERENCES app_users(id),
    FOREIGN KEY (receipt_file_id) REFERENCES private_files(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;

CREATE TABLE moderation_cases (
    id bigint NOT NULL AUTO_INCREMENT PRIMARY KEY,
    reporter_id bigint NOT NULL,
    car_id bigint,
    event_id bigint,
    subject_user_id bigint,
    kind varchar(24) NOT NULL CHECK (kind IN ('content_report','result_appeal','funds_dispute')),
    status varchar(24) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending','investigating','resolved','dismissed')),
    description text NOT NULL CHECK (TRIM(description) <> ''),
    evidence_file_id bigint,
    resolved_by bigint,
    resolution text,
    created_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    resolved_at datetime(6),
    CHECK (((car_id IS NOT NULL) + (event_id IS NOT NULL) + (subject_user_id IS NOT NULL)) = 1),
    CHECK (status NOT IN ('resolved','dismissed') OR
        (resolved_by IS NOT NULL AND resolved_at IS NOT NULL AND resolution IS NOT NULL)),
    FOREIGN KEY (reporter_id) REFERENCES app_users(id),
    FOREIGN KEY (car_id) REFERENCES car_sessions(id),
    FOREIGN KEY (event_id) REFERENCES events(id),
    FOREIGN KEY (subject_user_id) REFERENCES app_users(id),
    FOREIGN KEY (evidence_file_id) REFERENCES private_files(id),
    FOREIGN KEY (resolved_by) REFERENCES app_users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
CREATE INDEX moderation_cases_queue_idx ON moderation_cases (status, created_at, id);

CREATE TABLE audit_events (
    id bigint NOT NULL AUTO_INCREMENT PRIMARY KEY,
    actor_id bigint,
    action varchar(80) NOT NULL,
    object_type varchar(60) NOT NULL,
    object_key varchar(512) NOT NULL,
    car_id bigint,
    event_id bigint,
    reason text,
    before_data json,
    after_data json,
    request_key varchar(191),
    occurred_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    FOREIGN KEY (actor_id) REFERENCES app_users(id),
    FOREIGN KEY (car_id) REFERENCES car_sessions(id),
    FOREIGN KEY (event_id) REFERENCES events(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
CREATE INDEX audit_events_object_idx ON audit_events (object_type, object_key, occurred_at DESC);
CREATE INDEX audit_events_event_idx ON audit_events (event_id, occurred_at DESC);
CREATE INDEX audit_events_car_idx ON audit_events (car_id, occurred_at DESC);

CREATE VIEW confirmed_car_history AS
SELECT r.car_id, r.round_no, p.user_id, p.game_id_snapshot, p.`rank`, p.points, r.confirmed_at
FROM car_rounds r JOIN car_round_players p ON p.round_id = r.id
WHERE r.status = 'confirmed' AND p.excluded_at IS NULL AND p.`rank` IS NOT NULL;


CREATE TABLE event_reserve_invitations (
    id bigint NOT NULL AUTO_INCREMENT PRIMARY KEY,
    event_id bigint NOT NULL,
    user_id bigint NOT NULL,
    invited_by bigint NOT NULL,
    status varchar(12) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','declined')),
    created_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    UNIQUE (event_id,user_id),
    INDEX event_reserve_invitations_inbox (user_id,created_at),
    FOREIGN KEY (event_id) REFERENCES events(id),
    FOREIGN KEY (user_id) REFERENCES app_users(id),
    FOREIGN KEY (invited_by) REFERENCES app_users(id)
) ENGINE=InnoDB;
