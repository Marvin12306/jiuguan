package cn.jiuguan.dto;

/** 赞助记录。canConfirm / canRefund 按当前登录者是否有权操作算好。 */
public record EventSponsor(
    String id,
    String name,
    long amountFen,
    String status,
    String kind,
    boolean canConfirm,
    boolean canRefund) {}
