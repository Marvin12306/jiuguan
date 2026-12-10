package cn.jiuguan.dto;

import com.fasterxml.jackson.annotation.JsonInclude;

/**
 * 微信提醒订阅入口。
 *
 * <p>templateId 为 null 表示当前不可订阅；kind 区分是定时提醒、满员提醒还是赛事开赛提醒。
 *
 * <p>reason 说明「为什么不能订阅」，让前端能对未订阅的用户给出准确提示，
 * 而不是一律显示「当前无法订阅」。可订阅或已订阅时为 null。
 *
 * <p>reason 只在非 null 时序列化：templateId 和 kind 仍照旧输出 null，
 * 已有前端按「字段存在且为 null」判断，不改动这个形状。
 *
 * <ul>
 *   <li>{@code not_member} 还没加入车队 / 还没报名（或只是候补）</li>
 *   <li>{@code no_wechat} 账号没绑定微信身份</li>
 *   <li>{@code full} 车队已满员，无法再订阅满员提醒</li>
 *   <li>{@code closed} 车队已发车或解散、赛事已开赛或结束</li>
 *   <li>{@code unconfigured} 服务端没配提醒模板（运维问题，前端不应展示）</li>
 * </ul>
 */
public record WechatReminderOption(String templateId, boolean subscribed, String kind,
                                   @JsonInclude(JsonInclude.Include.NON_NULL) String reason) {
    public WechatReminderOption(String templateId, boolean subscribed, String kind) {
        this(templateId, subscribed, kind, null);
    }
}
