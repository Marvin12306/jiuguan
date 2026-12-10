package cn.jiuguan.mapper.model;

/** 补位候选：上一轮未晋级选手或候补名单第一位。 */
public record EventCandidateRow(Long id, String gameId, String name) {}
