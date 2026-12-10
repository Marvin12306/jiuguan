package cn.jiuguan.dto;

import java.time.Instant;

/** 赛事摘要与详情里的赛事信息。 */
public record EventView(
    String id,
    String organizerId,
    String organizer,
    String title,
    int capacity,
    int confirmed,
    int waiting,
    Instant signupClosesAt,
    Instant startsAt,
    String status,
    String template,
    String instructions,
    long poolFen,
    Instant signupOpensAt,
    String teamMode,
    Integer teamSize,
    Boolean teammatesTogether,
    boolean advanceByTeamScore,
    boolean instantEvent,
    String champion,
    EventChampionTeam championTeam) {}
