package cn.jiuguan.dto;

/** 弃权补位结果。replacementName 为空表示只移除了选手、没有补上。 */
public record EventSeatReplacement(String withdrawnName, String replacementName, int seatNumber) {}
