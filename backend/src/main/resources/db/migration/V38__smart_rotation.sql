ALTER TABLE event_rule_templates
    ADD COLUMN rotation_every SMALLINT NULL,
    ADD CONSTRAINT chk_rotation_every CHECK (rotation_every IS NULL OR
        (advance_totals IS NOT NULL AND rotation_every BETWEEN 1 AND regular_games - 1));

INSERT INTO event_rule_templates
    (code,version,title,regular_games,advance_totals,rotation_every,final_kind,final_games,
     single_table,source_url,check_threshold,team_mode,team_size,teammates_together,advance_by_team_score)
VALUES
    ('rotation_cup',1,'酒馆轮换积分赛',3,'8',1,'fixed_games',5,false,'',16,'individual',NULL,NULL,false),
    ('rotation_stars',1,'酒馆全明星积分赛',5,'8',1,'fixed_games',5,false,'',16,'individual',NULL,NULL,false),
    ('rotation_masters',1,'酒馆大师积分赛',5,'16,8',1,'fixed_games',5,false,'',16,'individual',NULL,NULL,false),
    ('rotation_teams',1,'酒馆团队轮换赛',5,'8',1,'fixed_games',3,false,'',NULL,'random',2,false,true);
