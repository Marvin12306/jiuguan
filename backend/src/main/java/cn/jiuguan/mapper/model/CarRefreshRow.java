package cn.jiuguan.mapper.model;

/** 成绩变更信号：最近一条车队审计的编号加上车队状态，前端据此决定是否重拉详情。 */
public record CarRefreshRow(String revision, String status) {}
