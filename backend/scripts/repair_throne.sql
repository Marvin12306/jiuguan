-- MySQL 8. Run in a fresh connection after upgrading all settlement writers.
-- By default only preview. To apply, set @expect_season, @expect_seq,
-- @expect_progress and @expect_clear to the reviewed counts in that connection.
-- Use the same clock -> season lock order as CrownLedger and CrownViews.wear.
START TRANSACTION;
SET @season_id = NULL, @last_seq = NULL;
SELECT active_season_id INTO @season_id FROM community_season_clock WHERE id=1 FOR SHARE;
SELECT last_seq INTO @last_seq FROM crown_season WHERE season_id=@season_id FOR UPDATE;

-- The bug changed only bestDefenses. The ledger, including its current revisions
-- after corrections and account merges, still records the true defending player.
CREATE TEMPORARY TABLE throne_fix (
    user_id BIGINT PRIMARY KEY, old_best INT NOT NULL, true_best INT NOT NULL,
    clear_main BOOLEAN NOT NULL
) ENGINE=InnoDB;
INSERT INTO throne_fix (user_id,old_best,true_best,clear_main)
WITH played AS (
    SELECT g.seq,g.revision,x.seq AS changed,
           MAX(x.seq) OVER (ORDER BY g.seq) AS last_change
    FROM crown_game g
    LEFT JOIN crown_change x ON x.season_id=g.season_id AND x.seq=g.seq AND x.step=1
    WHERE g.season_id=@season_id AND NOT g.voided
), wins AS (
    SELECT w.user_id,
           MAX(IF(p.changed IS NOT NULL AND x.kind='DEFEND' AND x.holder_id=w.user_id,
                  x.defenses,0)) AS true_best,
           MAX(IF(p.changed IS NULL AND x.holder_id<>w.user_id,x.defenses,0)) AS inherited
    FROM played p
    JOIN crown_game_place w ON w.season_id=@season_id AND w.seq=p.seq
                           AND w.revision=p.revision AND w.rank_no=1
    JOIN crown_change x ON x.season_id=@season_id AND x.seq=p.last_change AND x.step=1
    GROUP BY w.user_id
)
SELECT w.user_id,w.inherited,w.true_best,
       IF(w.true_best=0 AND d.main_key='throne',1,0)
FROM wins w JOIN crown_progress p ON p.season_id=@season_id AND p.user_id=w.user_id
LEFT JOIN crown_display d ON d.user_id=w.user_id
WHERE w.inherited>w.true_best AND p.state_json->>'$.bestDefenses'=w.inherited;

SELECT COUNT(*),COALESCE(SUM(clear_main),0) INTO @affected,@cleared FROM throne_fix;
SET @apply_fix = COALESCE(@season_id=@expect_season AND @last_seq=@expect_seq
                 AND @affected=@expect_progress AND @cleared=@expect_clear AND @affected>0,0);
SELECT @season_id AS season_id,@last_seq AS last_seq,@affected AS progress_to_fix,
       @cleared AS selections_to_clear,@apply_fix AS applying;

-- One atomic statement, no changes to other JSON keys, badge choices or privacy.
UPDATE crown_progress p JOIN throne_fix f ON f.user_id=p.user_id
LEFT JOIN crown_display d ON d.user_id=p.user_id AND f.clear_main AND d.main_key='throne'
SET p.state_json=JSON_SET(p.state_json,'$.bestDefenses',f.true_best),d.main_key=NULL
WHERE @apply_fix=1 AND p.season_id=@season_id AND p.state_json->>'$.bestDefenses'=f.old_best;
SET @changed = ROW_COUNT();
SET @finish = IF(@apply_fix=1 AND @changed=@affected+@cleared,'COMMIT','ROLLBACK');
PREPARE finish_fix FROM @finish;
EXECUTE finish_fix;
DEALLOCATE PREPARE finish_fix;
SELECT @finish AS outcome,@changed AS rows_changed;
DROP TEMPORARY TABLE throne_fix;
