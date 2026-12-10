package cn.jiuguan.mapper.model;

import java.time.LocalDateTime;

/** 提醒的投递内容：微信 openid、标题和发生时间（库内是 UTC）。 */
public record ReminderDeliveryRow(String openId, String title, LocalDateTime time) {}
