package cn.jiuguan.dto;

import java.util.List;

/** 桌内排名。advanced 为空表示这一桌还没结算。 */
public record EventScoreTableStanding(
    int place,
    String name,
    int points,
    List<EventScoreGameResult> games,
    Boolean advanced,
    @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL)
    Integer overallPlace) {}
