package cn.jiuguan.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/** 取消赛事。 */
public record EventCancelRequest(@NotBlank @Size(max = 500) String reason) {}
