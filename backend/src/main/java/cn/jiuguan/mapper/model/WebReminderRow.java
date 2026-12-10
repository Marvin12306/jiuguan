package cn.jiuguan.mapper.model;

import java.time.LocalDateTime;

/** 收件箱一行。id 与 target_id 按字符串返回，前端直接当消息键用。 */
public record WebReminderRow(String id, String kind, String targetId, String title,
                             LocalDateTime occurredAt, Boolean read) {}
