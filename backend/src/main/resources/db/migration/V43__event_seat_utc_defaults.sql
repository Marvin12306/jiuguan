-- DATETIME 不转换时区。直接导入和手工重抽也必须和应用的 UTC 离席时间一致。
ALTER TABLE event_table_seats ALTER COLUMN seated_at SET DEFAULT (UTC_TIMESTAMP(6));
ALTER TABLE event_draw_entries ALTER COLUMN captured_at SET DEFAULT (UTC_TIMESTAMP(6));
ALTER TABLE event_draws ALTER COLUMN created_at SET DEFAULT (UTC_TIMESTAMP(6));
