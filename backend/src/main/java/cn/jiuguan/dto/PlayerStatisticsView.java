package cn.jiuguan.dto;

/** 个人页统计：参加过的车队、赛事、作为队长发过的完整车，以及两类玩法的战绩与成就。 */
public record PlayerStatisticsView(long carsJoined, long eventsPlayed, long carsHosted,
                                   PlayerPerformance casual, PlayerPerformance competition,
                                   PlayerAchievements achievements) {}
