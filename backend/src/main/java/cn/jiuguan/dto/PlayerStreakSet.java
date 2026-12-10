package cn.jiuguan.dto;

/** 一类玩法下的两条成就线：连续吃鸡、连续第八。 */
public record PlayerStreakSet(PlayerStreak wins, PlayerStreak eighths) {}
