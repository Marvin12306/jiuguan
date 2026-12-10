package cn.jiuguan.mapper.model;

import java.time.LocalDateTime;

/** 审计查询的一行，字段与 {@code AdminAuditEntry} 一一对应。 */
public record AdminAuditRow(
    String action,
    String targetType,
    String targetId,
    String targetName,
    String actor,
    String reason,
    String beforeStatus,
    String afterStatus,
    LocalDateTime occurredAt,
    String beforeAdministrator,
    String afterAdministrator,
    Integer tableNumber,
    Integer gameNumber,
    String withdrawnPlayer,
    String replacementPlayer,
    Integer seatNumber,
    Integer stageNumber) {}
