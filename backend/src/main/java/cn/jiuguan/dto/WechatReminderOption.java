package cn.jiuguan.dto;

/**
 * 微信提醒订阅入口。
 * templateId 为 null 表示当前不可订阅（没配置模板、已订阅或已满员），
 * kind 区分是定时提醒、满员提醒还是赛事开赛提醒。
 */
public record WechatReminderOption(String templateId, boolean subscribed, String kind) {}
