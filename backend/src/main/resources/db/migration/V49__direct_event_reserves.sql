-- 管理方直接添加与选手本人接受邀请分开记录，不改动历史邀请。
ALTER TABLE event_reserve_invitations
    DROP CHECK event_reserve_invitations_chk_1,
    ADD CONSTRAINT chk_event_reserve_status CHECK (status IN ('pending','accepted','declined','added'));
