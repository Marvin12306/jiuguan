package cn.jiuguan.mapper.model;

import java.time.LocalDateTime;

/** 一条待发送的赛事开赛提醒。 */
public record EventReminderDueRow(long eventId, long userId, String openId, String title, LocalDateTime time) {}
