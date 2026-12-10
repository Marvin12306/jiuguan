package cn.jiuguan.mapper.model;

/** 首页五个计数，一次查询取回。 */
public record AdminOverviewRow(Long players, Long activeCars, Long activeEvents, Long openCases, Long blockedEvents) {}
