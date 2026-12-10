package cn.jiuguan.mapper.model;

/** 报名 ID 到战队 ID 的映射，只收已加入战队的报名。 */
public record EventTeamIdRow(Long registration, Long teamId) {}
