package cn.jiuguan.dto;

/** 我收到的替补邀请。available 表示现在还能不能接受。 */
public record EventReserveInvitation(
    String eventId,
    String title,
    String inviter,
    String status,
    boolean available) {}
