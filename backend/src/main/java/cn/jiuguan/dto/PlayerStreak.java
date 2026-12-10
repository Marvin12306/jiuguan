package cn.jiuguan.dto;

/**
 * 连胜/连八成就进度。unlockedAt 是已经解锁到的档位，nextGoal 是下一档，
 * 全部档位都解锁后 nextGoal 为 null。
 */
public record PlayerStreak(long current, long best, int unlockedAt, Integer nextGoal) {}
