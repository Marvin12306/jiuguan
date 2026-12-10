package cn.jiuguan.mapper.model;

import java.time.LocalDateTime;

/**
 * 工单列表的查询结果行：工单与举报人、赛事标题、车队标题做了连接。
 * 时间保持数据库原始的 UTC LocalDateTime，由 Service 转成 Instant。
 */
public record ModerationCaseRow(
    String id,
    String kind,
    String status,
    String targetType,
    String targetId,
    String targetTitle,
    String reporter,
    String description,
    String resolution,
    LocalDateTime createdAt,
    LocalDateTime resolvedAt) {}
