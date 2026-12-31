-- 发车权限独立于玩家身份和管理员权限。存量用户及普通新用户沿用原有行为。
ALTER TABLE app_users ADD COLUMN can_create_car BOOLEAN NOT NULL DEFAULT TRUE;
