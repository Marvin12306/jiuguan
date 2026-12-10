package cn.jiuguan.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/** 只需要填理由的运营操作。 */
public record AdminReason(@NotBlank @Size(max = 500) String reason) {}
