package cn.jiuguan.mapper.model;

/**
 * 赛事提醒的可订阅性诊断。语义同 {@link CarReminderStatusRow}：
 * 每个条件单独成列，便于区分不可订阅的原因。赛事不存在时返回 null。
 */
public record EventReminderStatusRow(Boolean open, Boolean confirmed, Boolean wechat) {}
