package cn.jiuguan.mapper.model;

/** 处理邀请前读到的待处理信息；状态在加锁后要重读一次。 */
public record PendingInvitation(Long carId, Long invitee, String status) {}
