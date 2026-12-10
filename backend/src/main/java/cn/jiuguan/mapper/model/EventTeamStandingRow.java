package cn.jiuguan.mapper.model;

/** 团队总分行：按阶段汇总已确认对局的积分。 */
public record EventTeamStandingRow(Integer stageNo, String name, Long points, Boolean qualified) {}
