package cn.jiuguan.dto;

import java.time.Instant;

/** 运营后台的玩家档案。 */
public record AdminPlayerRecord(
    String id,
    String displayName,
    String gameId,
    String status,
    boolean administrator,
    String username,
    boolean webPassword,
    boolean wechatBound,
    Instant createdAt) {}
