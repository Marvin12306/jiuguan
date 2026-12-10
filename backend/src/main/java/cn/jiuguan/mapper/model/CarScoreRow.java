package cn.jiuguan.mapper.model;

/**
 * 本局成绩行。points 是 car_round_players 的生成列（9 - 名次）；
 * 草稿状态下 Service 会把 points 置空，只在已确认的局里对外给分。
 */
public record CarScoreRow(String playerId, String displayName, Integer rank, Integer points, Boolean leaving,
    Boolean selfReported, Long version) {}
