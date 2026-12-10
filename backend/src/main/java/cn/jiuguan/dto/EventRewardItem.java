package cn.jiuguan.dto;

/** 奖励方案里的一项。现金只有金额，实物只有名称和数量。 */
public record EventRewardItem(
    String id,
    int rank,
    String kind,
    Long amountFen,
    String goodsName,
    Integer quantity,
    String sponsor) {}
