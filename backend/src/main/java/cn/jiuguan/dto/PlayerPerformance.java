package cn.jiuguan.dto;

/** 战绩汇总：对局数、总积分、吃鸡次数、前四次数。 */
public record PlayerPerformance(long games, long points, long wins, long topFour) {}
