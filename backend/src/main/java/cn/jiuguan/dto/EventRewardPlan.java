package cn.jiuguan.dto;

import java.util.List;

/** 奖励方案整体：方案项、发放记录，以及当前登录者能不能改。 */
public record EventRewardPlan(
    boolean locked,
    boolean editable,
    boolean organizer,
    boolean payoutEditable,
    long allocatedFen,
    List<EventRewardItem> items,
    List<EventRewardPayout> payouts) {}
