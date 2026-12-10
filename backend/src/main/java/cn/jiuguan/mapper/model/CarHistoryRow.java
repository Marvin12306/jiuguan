package cn.jiuguan.mapper.model;

/** 已确认局的历史成绩行，来自 confirmed_car_history 视图。 */
public record CarHistoryRow(Integer roundNo, String playerId, String displayName, Integer rank, Integer points) {}
