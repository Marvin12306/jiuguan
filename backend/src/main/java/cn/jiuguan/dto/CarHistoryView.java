package cn.jiuguan.dto;

/** 已确认局的历史成绩。 */
public record CarHistoryView(int roundNo, String playerId, String displayName, int rank, int points) {}
