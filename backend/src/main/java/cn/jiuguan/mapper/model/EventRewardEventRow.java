package cn.jiuguan.mapper.model;

/** 奖励模块关心的赛事状态。beforeStart 是数据库侧按当前时间算的。 */
public record EventRewardEventRow(Long organizer, Boolean locked, Boolean beforeStart, String status) {}
