package cn.jiuguan.dto;

/** 合并对局后的两条成就进度：连续第一与连续第八。 */
public record PlayerStreakSet(PlayerStreak wins, PlayerStreak eighths) {}
