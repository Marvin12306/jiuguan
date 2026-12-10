package cn.jiuguan.mapper.model;

import java.time.LocalDateTime;

/** 玩家档案行。createdAt 是 UTC 的 LocalDateTime，Service 里再转 Instant。 */
public record AdminPlayerRow(
    Long id,
    String displayName,
    String gameId,
    String status,
    Boolean administrator,
    String username,
    Boolean webPassword,
    Boolean wechatBound,
    LocalDateTime createdAt) {}
