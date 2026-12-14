package cn.jiuguan.mapper.model;

/**
 * 一名选手在一张桌上一局已确认的成绩。
 * 积分聚合和排序在 Service 里做，因为要按「各局最佳名次」这类规则比较。
 */
public record EventGameRankRow(
    Long desk,
    Long registration,
    String snapshot,
    Integer game,
    Integer rank,
    Integer points, Integer originalTable) {}
