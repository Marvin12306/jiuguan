package cn.jiuguan.dto;

import java.time.Instant;

/** 审计流水里的一行。补位相关的四个字段只在缺席移除/补位动作上有值。 */
public record AdminAuditEntry(
    String action,
    String targetType,
    String targetId,
    String targetName,
    String actor,
    String reason,
    String beforeStatus,
    String afterStatus,
    Instant occurredAt,
    String beforeAdministrator,
    String afterAdministrator,
    Integer tableNumber,
    Integer gameNumber,
    String withdrawnPlayer,
    String replacementPlayer,
    Integer seatNumber,
    Integer stageNumber) {}
