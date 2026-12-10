package cn.jiuguan.mapper.model;

/** 赞助记录行。name 已按是否匿名处理过。 */
public record EventSponsorRow(String id, String name, Long amountFen, String status, String kind) {}
