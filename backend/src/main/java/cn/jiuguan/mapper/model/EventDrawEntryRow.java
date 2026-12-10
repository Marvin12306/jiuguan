package cn.jiuguan.mapper.model;

/** 参加本轮抽签的选手：报名 ID、战网 ID 快照和所属战队。 */
public record EventDrawEntryRow(Long registration, String gameId, Long teamId) {}
