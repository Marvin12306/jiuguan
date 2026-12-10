package cn.jiuguan.dto;

/**
 * 本局成绩。草稿状态（未确认的局）只给名次不给积分，
 * points 为 null，前端据此区分「已确认」和「进行中」。
 */
public record CarScoreView(String playerId, String displayName, Integer rank, Integer points, boolean leaving,
    boolean selfReported, long version) {}
