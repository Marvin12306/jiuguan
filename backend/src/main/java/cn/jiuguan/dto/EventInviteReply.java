package cn.jiuguan.dto;

import jakarta.validation.constraints.NotNull;

/** 接受或拒绝替补邀请。 */
public record EventInviteReply(@NotNull Boolean accept) {}
