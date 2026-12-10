package cn.jiuguan.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

/** 授予或撤销平台管理员权限。 */
public record AdminPermissions(
    @NotNull Boolean administrator,
    @NotBlank @Size(max = 500) String reason) {}
