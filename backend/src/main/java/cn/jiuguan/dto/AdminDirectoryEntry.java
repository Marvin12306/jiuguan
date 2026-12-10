package cn.jiuguan.dto;

import java.time.Instant;

/** 管理目录里的一项。玩家带登录方式，车队和赛事只有名称与状态。 */
public record AdminDirectoryEntry(
    String id,
    String name,
    String relatedName,
    String status,
    Instant createdAt,
    String username,
    boolean webPassword,
    boolean wechatBound) {}
