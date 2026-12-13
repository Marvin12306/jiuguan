-- 首次建立赛季：把全部已确认对局统一归入 S1，并立即进入 S1。
-- 仅在没有任何赛季记录时生效，可重复执行；已有赛季时全部语句不写入数据。
-- 执行前应停止玩家端与管理端服务，避免与对局确认并发。
START TRANSACTION;

SELECT active_season_id INTO @previous_season
FROM community_season_clock WHERE id = 1 FOR UPDATE;

INSERT INTO community_seasons(name, starts_at, created_by)
SELECT 'S1', COALESCE((SELECT MIN(created_at) FROM app_users), UTC_TIMESTAMP(6)),
       (SELECT id FROM app_users WHERE is_platform_admin = 1 ORDER BY id LIMIT 1)
WHERE NOT EXISTS (SELECT 1 FROM community_seasons)
  AND EXISTS (SELECT 1 FROM app_users WHERE is_platform_admin = 1);
SET @created = ROW_COUNT();

SET @s1_id = (SELECT id FROM community_seasons WHERE name = 'S1' AND @created = 1 LIMIT 1);

UPDATE community_season_clock SET active_season_id = @s1_id WHERE id = 1 AND @created = 1;

INSERT INTO season_hosted_rounds(round_id, season_id, captain_id)
SELECT round.id, @s1_id, car.captain_id
FROM car_rounds round JOIN car_sessions car ON car.id = round.car_id
WHERE @created = 1 AND round.status = 'confirmed'
  AND (SELECT COUNT(DISTINCT player.`rank`) FROM car_round_players player
       WHERE player.round_id = round.id AND player.excluded_at IS NULL AND player.`rank` IS NOT NULL) = 8
ON DUPLICATE KEY UPDATE season_id = season_id;

INSERT INTO season_achievement_progress(season_id, user_id, wins_current, wins_best, eighths_current, eighths_best)
SELECT @s1_id, user_id,
       MAX(CASE WHEN placement = 1 AND closest = 1 THEN length ELSE 0 END),
       MAX(CASE WHEN placement = 1 THEN length ELSE 0 END),
       MAX(CASE WHEN placement = 8 AND closest = 1 THEN length ELSE 0 END),
       MAX(CASE WHEN placement = 8 THEN length ELSE 0 END)
FROM (
    SELECT user_id, placement, MIN(recent) AS closest, COUNT(*) AS length
    FROM (
        SELECT user_id, placement,
               ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY confirmed_at DESC, source_type DESC, match_id DESC) AS recent,
               ROW_NUMBER() OVER (PARTITION BY user_id, placement ORDER BY confirmed_at DESC, source_type DESC, match_id DESC) AS rank_recent
        FROM (
            SELECT player.user_id, player.`rank` AS placement, round.confirmed_at, 0 AS source_type, round.id AS match_id
            FROM car_round_players player JOIN car_rounds round ON round.id = player.round_id
            WHERE round.status = 'confirmed' AND player.excluded_at IS NULL AND player.`rank` IS NOT NULL
            UNION ALL
            SELECT registration.user_id, result.`rank`, game.confirmed_at, 1, game.id
            FROM event_games game
            JOIN event_game_results result ON result.game_id = game.id AND result.state = 'confirmed'
            JOIN event_table_seats seat ON seat.id = result.seat_id
            JOIN event_registrations registration ON registration.id = seat.registration_id
            WHERE game.status = 'confirmed' AND result.`rank` IS NOT NULL
        ) placements
    ) numbered WHERE placement IN (1, 8)
    GROUP BY user_id, placement, recent - rank_recent
) streaks
WHERE @created = 1
GROUP BY user_id
ON DUPLICATE KEY UPDATE
    wins_current = VALUES(wins_current), wins_best = VALUES(wins_best),
    eighths_current = VALUES(eighths_current), eighths_best = VALUES(eighths_best);

INSERT INTO audit_events(actor_id, action, object_type, object_key, before_data, after_data)
SELECT created_by, 'season.initialized', 'season', CAST(id AS CHAR),
       JSON_OBJECT('seasonId', @previous_season), JSON_OBJECT('seasonId', id, 'name', name)
FROM community_seasons WHERE id = @s1_id AND @created = 1;

COMMIT;
