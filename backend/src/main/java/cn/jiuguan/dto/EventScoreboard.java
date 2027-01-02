package cn.jiuguan.dto;

import java.time.Instant;
import java.util.List;

/** 成绩页整体：当前阶段的各桌、决赛结果和历史。 */
public record EventScoreboard(
    int stageNo,
    Integer gameLimit,
    Integer pointsThreshold,
    Integer checkThreshold,
    boolean organizer,
    Instant roundStartsAt,
    boolean waitingForRound,
    List<EventScoreDesk> desks,
    List<EventScoreResult> results,
    List<EventScoreTableHistory> history,
    Integer rotationEvery,
    Integer qualifyingPlaces,
    List<Ranking> leaderboard) {
    public record Ranking(String name, int points, int games, boolean mine,
        @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL)
        List<Member> members) {}
    public record Member(String name, int points, List<EventScoreGameResult> games, boolean mine) {}
}
