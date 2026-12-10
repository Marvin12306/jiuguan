package cn.jiuguan.dto;

/** 运营后台首页的五个计数。 */
public record AdminOverview(long players, long activeCars, long activeEvents, long openCases, long blockedEvents) {}
