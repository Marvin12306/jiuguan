package cn.jiuguan.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/** 按战网 ID 邀请候补。 */
public record EventReserveInviteRequest(@NotBlank @Size(max = 100) String gameId) {}
