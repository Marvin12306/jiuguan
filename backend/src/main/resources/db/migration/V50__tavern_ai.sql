-- 金额为人民币元，保留亚分精度。密钥和模型地址只由服务端环境提供。
CREATE TABLE ai_settings (
    id TINYINT PRIMARY KEY,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    assistant BOOLEAN NOT NULL DEFAULT TRUE,
    report BOOLEAN NOT NULL DEFAULT TRUE,
    analysis BOOLEAN NOT NULL DEFAULT TRUE,
    daily BOOLEAN NOT NULL DEFAULT TRUE,
    auto_daily BOOLEAN NOT NULL DEFAULT FALSE,
    daily_limit INT NOT NULL DEFAULT 3,
    monthly_budget DECIMAL(10,2) NOT NULL DEFAULT 50.00,
    revision BIGINT NOT NULL DEFAULT 1,
    CHECK (id=1),
    CHECK (daily_limit BETWEEN 1 AND 100),
    CHECK (monthly_budget BETWEEN 0.01 AND 10000)
) ENGINE=InnoDB;
INSERT INTO ai_settings(id) VALUES(1);

-- 一次生成只有一条记录。北京时间的记账日期在预占时固定，跨日返回仍结算到原账期。
CREATE TABLE ai_calls (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    actor_id BIGINT,
    feature VARCHAR(16) NOT NULL,
    billing_day DATE NOT NULL,
    fingerprint CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    mode VARCHAR(16) NOT NULL,
    model VARCHAR(100) NOT NULL,
    status VARCHAR(16) NOT NULL,
    reserved DECIMAL(14,8) NOT NULL DEFAULT 0,
    cost DECIMAL(14,8) NOT NULL DEFAULT 0,
    input_tokens INT NOT NULL DEFAULT 0,
    output_tokens INT NOT NULL DEFAULT 0,
    latency_ms INT NOT NULL DEFAULT 0,
    message VARCHAR(160) NOT NULL DEFAULT '',
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    finished_at DATETIME(6),
    CHECK (status IN ('pending','success','failed','uncertain','cached','denied')),
    CHECK (feature IN ('assistant','analysis','daily','report')),
    CHECK (cost>=0 AND reserved>=0),
    INDEX ai_actor_day (actor_id,billing_day,status),
    INDEX ai_month (billing_day,status),
    INDEX ai_status_age (status,created_at),
    INDEX ai_content (fingerprint,status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- 仅保存已通过校验的去标识化成稿。调用日志查询不接触正文。
CREATE TABLE ai_outputs (
    fingerprint CHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
    call_id BIGINT NOT NULL UNIQUE,
    content TEXT NOT NULL,
    FOREIGN KEY (call_id) REFERENCES ai_calls(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
