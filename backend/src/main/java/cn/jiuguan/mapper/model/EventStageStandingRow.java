package cn.jiuguan.mapper.model;

/**
 * 写入阶段结算的一行。ranks 是已排序的名次列表，按 JSON 数组文本存。
 * tieBreakNote 记录本桌用了哪套决胜规则。
 */
public record EventStageStandingRow(
    Long eventId,
    Long stageId,
    Long registration,
    Integer tablePlace,
    Integer overallPlace,
    Integer stagePoints,
    String orderedRanks,
    Integer lastGameRank,
    String tieBreakNote,
    Boolean advanced) {}
