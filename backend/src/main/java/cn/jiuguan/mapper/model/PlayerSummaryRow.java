package cn.jiuguan.mapper.model;

/** 个人页统计的一行汇总，两类玩法的战绩都在里面。 */
public record PlayerSummaryRow(long carsJoined,
                               long casualGames, long casualPoints, long casualWins, long casualTopFour,
                               long competitionGames, long competitionPoints, long competitionWins,
                               long competitionTopFour, long eventsPlayed) {}
