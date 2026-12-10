package cn.jiuguan.mapper.model;

/**
 * 车队提醒的可订阅性诊断。
 *
 * <p>与 {@link CarEligibilityRow} 的区别：这个不把条件全塞进 WHERE，
 * 而是把每个条件单独算成布尔值返回，这样 service 层能区分「为什么不能订阅」
 * （没上车 / 没绑微信 / 已满员 / 车队已结束），前端才能给出准确提示。
 *
 * <p>车队不存在时整个查询返回 null。
 */
public record CarReminderStatusRow(Boolean open, Boolean member, Boolean wechat,
                                   Boolean unscheduled, Boolean hasRoom) {}
