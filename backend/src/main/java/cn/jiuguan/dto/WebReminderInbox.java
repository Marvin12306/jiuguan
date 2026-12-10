package cn.jiuguan.dto;

import java.util.List;

/** 站内提醒收件箱。hasNext 表示后面还有页。 */
public record WebReminderInbox(List<WebReminderMessage> messages, long unread, boolean hasNext) {}
