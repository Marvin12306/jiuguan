package cn.jiuguan.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;

/** 同时校验选中的玩家编号和当时显示的战网 ID，避免改名后误加。 */
public record EventReserveAdd(@Positive long playerId, @NotBlank @Size(max = 100) String gameId) {}
