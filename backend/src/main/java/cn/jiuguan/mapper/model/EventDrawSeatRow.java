package cn.jiuguan.mapper.model;

/**
 * 分桌座位行，把阶段、桌次、座位、选手和晋级标记一次取回，
 * 由 Service 在内存里分组成分轮次分桌的结构。
 *
 * <p>advanced 可能为空（该桌还没结算），保留可空以便区分「未晋级」和「未定」。
 */
public record EventDrawSeatRow(
    Integer round,
    String stageStatus,
    Integer table,
    Integer advanceCount,
    Integer advanceTotal,
    Integer seatNo,
    String displayName,
    Boolean advanced,
    String playerId,
    Long tableId,
    Long registrationId,
    Integer gameLimit,
    Boolean team,
    Boolean replacement,
    String teamName,
    Boolean captain) {}
