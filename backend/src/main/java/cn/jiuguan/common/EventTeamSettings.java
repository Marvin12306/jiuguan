package cn.jiuguan.common;

/** 赛事的战队设置：mode 为 individual / random / free，size 是每队人数。 */
public record EventTeamSettings(String mode, Integer size) {}
