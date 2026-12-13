-- 历史赞助补录：把系统上线前的 10 笔赞助登记为公共奖金池已到账，
-- 并把现有 20 场赛事的直接赞助全部改为公共池划拨。
--
-- 口径：
--   1. 现有 408.40 元「目前剩余奖金」是这 710 元的余额快照，补录后替换为 10 笔真实赞助。
--   2. 每场赛事原有金额不变，只是资金来源从直接赞助改为公共池划拨。
--   3. 已取消赛事按「赛事取消退回」规则退回公共池。
--
-- 执行要求：
--   * 只适用于线上当前账目，执行前必须停止玩家端与管理端，避免并发写入。
--   * 使用 mysql 客户端执行，并加 --default-character-set=utf8mb4。
--   * 任何前置条件或结果校验不满足都会整体回滚；迁移完成后重复执行不做任何改动。

DROP PROCEDURE IF EXISTS migrate_prize_pool_history;

DELIMITER $$
CREATE PROCEDURE migrate_prize_pool_history()
migrate_prize_pool_history: BEGIN
    DECLARE v_actor BIGINT DEFAULT NULL;
    DECLARE v_snapshot_id BIGINT DEFAULT NULL;
    DECLARE v_count BIGINT DEFAULT 0;
    DECLARE v_sum BIGINT DEFAULT 0;
    DECLARE v_bad BIGINT DEFAULT 0;
    DECLARE v_before JSON DEFAULT NULL;

    DECLARE EXIT HANDLER FOR SQLEXCEPTION
    BEGIN
        ROLLBACK;
        RESIGNAL;
    END;

    IF EXISTS (SELECT 1 FROM audit_events WHERE action = 'pool.history_s1_imported') THEN
        SELECT '历史赞助已经迁移，本次未做任何改动' AS result;
        LEAVE migrate_prize_pool_history;
    END IF;

    START TRANSACTION;

    SELECT id INTO v_actor FROM app_users
    WHERE is_platform_admin = 1
    ORDER BY (game_id = '酒馆运营#1415338459') DESC, id
    LIMIT 1;
    IF v_actor IS NULL THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = '缺少平台管理员账号';
    END IF;

    -- ---- 前置条件：线上账目必须与核对时一致 ----

    SELECT COUNT(*), COALESCE(SUM(amount_fen), 0) INTO v_count, v_sum FROM event_sponsorships;
    IF v_count <> 20 OR v_sum <> 53720 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = '赛事直接赞助与核对时的 20 笔、537.20 元不符';
    END IF;
    IF EXISTS (SELECT 1 FROM event_sponsorships WHERE status <> 'confirmed') THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = '存在未确认的赛事直接赞助';
    END IF;

    SELECT COUNT(*) INTO v_count FROM community_pool_allocations;
    IF v_count <> 0 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = '公共奖金池已有划拨记录';
    END IF;

    SELECT COUNT(*) INTO v_count FROM community_pool_donations;
    IF v_count <> 1 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = '公共奖金池现有赞助记录与核对时不符';
    END IF;
    SELECT id INTO v_snapshot_id FROM community_pool_donations
    WHERE amount_fen = 40840 AND note = '目前剩余奖金' AND confirmed_at IS NOT NULL;
    IF v_snapshot_id IS NULL THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = '未找到待替换的 408.40 元余额快照';
    END IF;

    SELECT COUNT(*) INTO v_count
    FROM (
        SELECT '炉石翼骁#5772' AS name, 38800 AS amount_fen
        UNION ALL SELECT '金色祖传硬币#5265', 5000
        UNION ALL SELECT '我见青山多妩媚丶#51215', 6600
        UNION ALL SELECT '沉默的蝰蛇#5123', 12800
        UNION ALL SELECT '乔瑟夫乔斯达#51715', 5000
        UNION ALL SELECT 'Sol#53939', 200
        UNION ALL SELECT '大嘟丨战斗之龙#5104', 100
        UNION ALL SELECT '多谋的小鬼#51414', 500
        UNION ALL SELECT '缘神#5216', 500
        UNION ALL SELECT 'Miracle#58363', 1500
    ) history
    JOIN app_users u ON u.game_id = history.name AND u.status = 'active';
    IF v_count <> 10 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = '历史赞助人账号不完整或存在重复';
    END IF;

    -- ---- 留存迁移前的完整账目，供操作记录追溯 ----

    SELECT JSON_OBJECT(
        'sponsorships', (SELECT JSON_ARRAYAGG(JSON_OBJECT(
            'id', id, 'eventId', event_id, 'kind', kind, 'submittedBy', submitted_by,
            'amountFen', amount_fen, 'status', status, 'confirmedAt', confirmed_at))
            FROM event_sponsorships),
        'snapshotDonation', (SELECT JSON_OBJECT(
            'id', id, 'submittedBy', submitted_by, 'amountFen', amount_fen, 'note', note,
            'confirmedAt', confirmed_at)
            FROM community_pool_donations WHERE id = v_snapshot_id)
    ) INTO v_before;

    -- ---- 1. 补录历史赞助，并移除余额快照 ----

    INSERT INTO community_pool_donations(submitted_by, amount_fen, public_anonymous, note, request_key,
                                         confirmed_by, confirmed_at)
    SELECT u.id, history.amount_fen, FALSE, '历史赞助补录（系统上线前）',
           CONCAT('history-s1-', u.id), v_actor, UTC_TIMESTAMP(6)
    FROM (
        SELECT '炉石翼骁#5772' AS name, 38800 AS amount_fen
        UNION ALL SELECT '金色祖传硬币#5265', 5000
        UNION ALL SELECT '我见青山多妩媚丶#51215', 6600
        UNION ALL SELECT '沉默的蝰蛇#5123', 12800
        UNION ALL SELECT '乔瑟夫乔斯达#51715', 5000
        UNION ALL SELECT 'Sol#53939', 200
        UNION ALL SELECT '大嘟丨战斗之龙#5104', 100
        UNION ALL SELECT '多谋的小鬼#51414', 500
        UNION ALL SELECT '缘神#5216', 500
        UNION ALL SELECT 'Miracle#58363', 1500
    ) history
    JOIN app_users u ON u.game_id = history.name AND u.status = 'active'
    ORDER BY history.amount_fen DESC, u.id;

    DELETE FROM community_pool_donations WHERE id = v_snapshot_id;

    -- ---- 2. 按赛事编号顺序，从赞助额最大的赞助开始依次划拨 ----
    -- 每场赛事的金额与原直接赞助一致；一笔赞助不够时由后续赞助补足。

    INSERT INTO community_pool_allocations(donation_id, event_id, amount_fen, request_key, created_by)
    SELECT donation.id, target.event_id,
           LEAST(target.cumulative, donation.cumulative)
               - GREATEST(target.cumulative - target.amount_fen, donation.cumulative - donation.amount_fen),
           CONCAT('history-s1-e', target.event_id), v_actor
    FROM (
        SELECT event_id, SUM(amount_fen) AS amount_fen,
               SUM(SUM(amount_fen)) OVER (ORDER BY event_id) AS cumulative
        FROM event_sponsorships GROUP BY event_id
    ) target
    JOIN (
        SELECT id, amount_fen,
               SUM(amount_fen) OVER (ORDER BY amount_fen DESC, submitted_by) AS cumulative
        FROM community_pool_donations WHERE request_key LIKE 'history-s1-%'
    ) donation
      ON LEAST(target.cumulative, donation.cumulative)
         > GREATEST(target.cumulative - target.amount_fen, donation.cumulative - donation.amount_fen);

    -- ---- 3. 已取消赛事的划拨退回公共池 ----

    UPDATE community_pool_allocations allocation
    JOIN events e ON e.id = allocation.event_id
    SET allocation.returned_at = UTC_TIMESTAMP(6), allocation.returned_by = v_actor,
        allocation.return_reason = '历史迁移：赛事已取消，资金退回公共奖金池'
    WHERE e.status = 'cancelled' AND allocation.request_key LIKE 'history-s1-e%';

    -- ---- 4. 操作记录 ----

    INSERT INTO audit_events(actor_id, action, object_type, object_key, event_id, after_data)
    SELECT v_actor, 'event.community_pool_allocated', 'event', CAST(target.event_id AS CHAR), target.event_id,
           JSON_OBJECT('amountFen', target.amount_fen, 'source', 'history-s1')
    FROM (
        SELECT event_id, SUM(amount_fen) AS amount_fen
        FROM event_sponsorships GROUP BY event_id
    ) target;

    INSERT INTO audit_events(actor_id, action, object_type, object_key, before_data, after_data)
    VALUES (v_actor, 'pool.history_s1_imported', 'pool', 'S1', v_before,
            JSON_OBJECT('donations', 10, 'donationsFen', 71000, 'allocatedFen', 38760,
                        'returnedFen', 14960, 'availableFen', 32240));

    -- ---- 5. 移除赛事直接赞助 ----

    DELETE FROM event_sponsorships;

    -- ---- 结果校验 ----

    SELECT COUNT(*) INTO v_count FROM event_sponsorships;
    IF v_count <> 0 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = '赛事直接赞助未清空';
    END IF;

    SELECT COUNT(*), COALESCE(SUM(amount_fen), 0) INTO v_count, v_sum FROM community_pool_donations;
    IF v_count <> 10 OR v_sum <> 71000 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = '公共奖金池到账金额不是 10 笔、710 元';
    END IF;

    SELECT COALESCE(SUM(CASE WHEN returned_at IS NULL THEN amount_fen END), 0),
           COALESCE(SUM(CASE WHEN returned_at IS NOT NULL THEN amount_fen END), 0)
    INTO v_sum, v_bad
    FROM community_pool_allocations;
    IF v_sum <> 38760 OR v_bad <> 14960 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = '划拨与退回金额与预期不符';
    END IF;

    -- 每场赛事的资金必须与迁移前一致：未取消的仍在赛事里，已取消的全部退回。
    SELECT COUNT(*) INTO v_bad
    FROM (
        SELECT event_id, SUM(amount_fen) AS direct_fen
        FROM JSON_TABLE(v_before, '$.sponsorships[*]'
             COLUMNS (event_id BIGINT PATH '$.eventId', amount_fen BIGINT PATH '$.amountFen')) listed
        GROUP BY event_id
    ) expected
    JOIN events e ON e.id = expected.event_id
    LEFT JOIN (
        SELECT event_id,
               COALESCE(SUM(CASE WHEN returned_at IS NULL THEN amount_fen END), 0) AS active_fen,
               COALESCE(SUM(CASE WHEN returned_at IS NOT NULL THEN amount_fen END), 0) AS returned_fen
        FROM community_pool_allocations GROUP BY event_id
    ) actual ON actual.event_id = expected.event_id
    WHERE (e.status = 'cancelled' AND (actual.active_fen <> 0 OR actual.returned_fen <> expected.direct_fen))
       OR (e.status <> 'cancelled' AND (actual.active_fen <> expected.direct_fen OR actual.returned_fen <> 0));
    IF v_bad <> 0 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = '存在赛事奖金金额与迁移前不一致';
    END IF;

    -- 赛事奖金只允许来自公共池，且展示金额等于当前有效划拨。
    SELECT COUNT(*) INTO v_bad
    FROM event_prize_balances balance
    WHERE balance.initial_fen <> 0 OR balance.additional_fen <> 0
       OR balance.pool_fen <> COALESCE((
            SELECT SUM(amount_fen) FROM community_pool_allocations allocation
            WHERE allocation.event_id = balance.event_id AND allocation.returned_at IS NULL), 0);
    IF v_bad <> 0 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = '存在赛事奖金来源不是公共池划拨';
    END IF;

    -- 任何一笔赞助的划拨总额都不能超过其到账金额。
    SELECT COUNT(*) INTO v_bad
    FROM community_pool_donations donation
    LEFT JOIN (
        SELECT donation_id, SUM(amount_fen) AS fen
        FROM community_pool_allocations GROUP BY donation_id
    ) used ON used.donation_id = donation.id
    WHERE COALESCE(used.fen, 0) > donation.amount_fen;
    IF v_bad <> 0 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = '存在赞助划拨超过到账金额';
    END IF;

    COMMIT;
END$$
DELIMITER ;

CALL migrate_prize_pool_history();

DROP PROCEDURE migrate_prize_pool_history;
