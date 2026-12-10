package cn.jiuguan.dto;

import java.time.Instant;

/** 一条站内提醒。 */
public record WebReminderMessage(String messageId, String kind, String id, String title,
                                 Instant occurrence, boolean read) {}
