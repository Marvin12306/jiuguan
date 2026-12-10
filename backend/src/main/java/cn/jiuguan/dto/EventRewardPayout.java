package cn.jiuguan.dto;

/** 发放记录。note 只对主办方可见，其他人拿到 null。 */
public record EventRewardPayout(
    String id,
    int rank,
    String name,
    String kind,
    Long amountFen,
    String goodsName,
    Integer quantity,
    String status,
    String note) {}
