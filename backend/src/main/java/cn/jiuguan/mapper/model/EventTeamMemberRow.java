package cn.jiuguan.mapper.model;

/** 战队与队员的连接行。没有队员时 member 为 null，Service 据此只收队名。 */
public record EventTeamMemberRow(String teamId, String name, String member) {}
