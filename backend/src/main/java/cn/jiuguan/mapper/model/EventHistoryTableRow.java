package cn.jiuguan.mapper.model;

/** 历史页的桌。settled 表示该阶段已结算。 */
public record EventHistoryTableRow(
    Long id,
    Integer stage,
    Integer number,
    Integer advanceCount,
    Integer advanceTotal,
    Boolean settled,
    Integer checkThreshold,
    Long stageId,
    Integer gameLimit,
    Boolean team) {}
