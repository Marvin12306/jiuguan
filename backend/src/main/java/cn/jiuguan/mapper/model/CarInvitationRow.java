package cn.jiuguan.mapper.model;

import java.time.LocalDateTime;

/** 邀请列表行，连接了车队标题与邀请双方昵称。 */
public record CarInvitationRow(
    String id,
    String carId,
    String carTitle,
    String inviter,
    String invitee,
    String status,
    LocalDateTime startsAt) {}
