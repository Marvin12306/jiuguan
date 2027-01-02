package cn.jiuguan.dto;

import java.time.Instant;
import java.util.List;

/** 人数、晋级名额均按人存储。团队晋级时客户端按队伍人数折算。 */
public record EventScheduleRound(int number, boolean finalRound, boolean published,
    String state, Instant startsAt, int players, int tableCount, Integer gameLimit,
    Integer pointsThreshold, Integer checkThreshold, Integer rotationEvery,
    Integer advancePlayers, Integer perTable, List<Desk> desks) {
    public record Desk(int number, int capacity, int confirmedGames) {}
}
