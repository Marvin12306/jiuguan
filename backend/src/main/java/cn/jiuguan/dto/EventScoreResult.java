package cn.jiuguan.dto;

import com.fasterxml.jackson.annotation.JsonInclude;

/** 决赛最终名次。 */
public record EventScoreResult(String name, int rank, int points, String playerId,
                               @JsonInclude(JsonInclude.Include.NON_NULL)
                               String teamName) {}
