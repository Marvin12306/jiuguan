package cn.jiuguan.dto;

import java.time.Instant;

/** 工单展示视图。targetType 为 car 或 event，时间按 UTC 存储、接口层转 Instant。 */
public record ModerationCaseView(
    String id,
    String kind,
    String status,
    String targetType,
    String targetId,
    String targetTitle,
    String reporter,
    String description,
    String resolution,
    Instant createdAt,
    Instant resolvedAt) {}
