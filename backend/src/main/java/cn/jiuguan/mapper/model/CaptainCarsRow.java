package cn.jiuguan.mapper.model;

/** 某个队长发过多少辆「每一局都登记完整」的车。 */
public record CaptainCarsRow(String captainId, long total) {}
