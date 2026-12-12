package cn.jiuguan.dto;

/** 成绩变更信号：前端轮询这个轻量接口，版本变了才重拉详情。 */
public record EventRefreshVersion(String revision, String status, boolean signupOpen, boolean started, Boolean roundReady) {}
