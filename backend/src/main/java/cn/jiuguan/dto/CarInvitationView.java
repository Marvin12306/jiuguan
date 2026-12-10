package cn.jiuguan.dto;

import java.time.Instant;

/** 邀请记录。 */
public record CarInvitationView(
    String id,
    String carId,
    String carTitle,
    String inviter,
    String invitee,
    String status,
    Instant startsAt) {}
