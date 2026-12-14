package cn.jiuguan.mapper.model;

/** 成绩页的原始座位行，含本局已登记的名次（未登记为 null）。 */
public record EventRawSeatRow(
    Long desk,
    String seatId,
    String name,
    Long userId,
    Integer rank,
    Long version,
    Long registration,
    String teamName,
    Boolean captain) {}
