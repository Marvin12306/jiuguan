package cn.jiuguan.mapper.model;

/**
 * 车队是否还能订阅提醒。
 * unscheduled 表示没填发车时间（走满员提醒模板），hasRoom 表示还有空位。
 */
public record CarEligibilityRow(Boolean unscheduled, Boolean hasRoom) {}
