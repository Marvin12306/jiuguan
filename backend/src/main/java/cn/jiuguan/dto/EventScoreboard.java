package cn.jiuguan.dto;

import java.util.List;

/** 成绩页整体：当前阶段的各桌、决赛结果和历史。 */
public record EventScoreboard(
    int stageNo,
    Integer gameLimit,
    Integer pointsThreshold,
    Integer checkThreshold,
    boolean organizer,
    List<EventScoreDesk> desks,
    List<EventScoreResult> results,
    List<EventScoreTableHistory> history) {}
