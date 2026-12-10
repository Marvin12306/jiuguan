package cn.jiuguan.mapper.model;

/** 本桌当前未确认对局里已被占掉的名次。 */
public record EventRankClaimRow(Long desk, String seatId, Integer rank) {}
