package cn.jiuguan.dto;

/** 团队总分行。 */
public record EventTeamStanding(int round, String name, long points, boolean advanced) {}
