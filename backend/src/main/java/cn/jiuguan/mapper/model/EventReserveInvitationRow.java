package cn.jiuguan.mapper.model;

/** 替补邀请行。available 表示现在还能不能接受（赛事是否仍在可递补的阶段）。 */
public record EventReserveInvitationRow(String eventId, String title, String inviter, String status, Boolean available) {}
