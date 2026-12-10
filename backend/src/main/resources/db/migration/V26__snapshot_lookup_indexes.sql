-- 「低于小毛」成就每次详情页都要按战网 ID 找对局，原表在 game_id_snapshot 上没有索引，
-- 查询只能全表扫 car_round_players / event_draw_entries，随历史数据线性变慢。
CREATE INDEX car_round_players_snapshot_idx ON car_round_players (game_id_snapshot, round_id);
CREATE INDEX event_draw_entries_snapshot_idx ON event_draw_entries (game_id_snapshot, draw_id);
