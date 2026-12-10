package cn.jiuguan.mapper.model;

import java.time.LocalDateTime;

/**
 * 赛事摘要行：赛事、主办方、当前规则版本、奖池和冠军信息连在一起。
 * champion_team_members 是数据库侧 JSON_ARRAYAGG 出来的字符串，由 Service 解析。
 */
public record EventRow(
    String id,
    String organizerId,
    String organizer,
    String title,
    Integer capacity,
    Integer confirmed,
    Integer waiting,
    LocalDateTime signupClosesAt,
    LocalDateTime startsAt,
    String status,
    String template,
    String instructions,
    Long poolFen,
    LocalDateTime signupOpensAt,
    String teamMode,
    Integer teamSize,
    Boolean teammatesTogether,
    Boolean advanceByTeamScore,
    Boolean instantEvent,
    String champion,
    String championTeamName,
    String championTeamMembers) {}
