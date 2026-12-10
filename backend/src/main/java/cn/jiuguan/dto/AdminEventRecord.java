package cn.jiuguan.dto;

import java.util.List;

/** 运营后台的赛事详情：详情、决赛结果和成绩页整体。 */
public record AdminEventRecord(EventDetail detail, List<EventScoreResult> results, EventScoreboard scoreboard) {}
