package cn.jiuguan.mapper.model;

/** 成绩变更信号：最近一条赛事审计的编号、状态，以及报名窗口和开赛时间是否已到。 */
public record EventRefreshRow(String revision, String status, Boolean signupOpen, Boolean started, Boolean roundReady) {}
