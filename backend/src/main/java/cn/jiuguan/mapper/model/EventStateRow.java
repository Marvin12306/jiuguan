package cn.jiuguan.mapper.model;

/** 赛事状态。started 是数据库侧按当前时间算的，不落库。 */
public record EventStateRow(Long organizer, String state, Boolean started) {}
