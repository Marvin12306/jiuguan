package cn.jiuguan.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/** 按战网 ID 邀请玩家上车。 */
public record CarInviteRequest(@NotBlank @Size(max = 100) String gameId) {}
