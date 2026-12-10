package cn.jiuguan.dto;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

/** 自己改密码。 */
public record AccountPasswordChange(
    @NotNull @Size(min = 10, max = 72) String currentPassword,
    @NotNull @Size(min = 10, max = 72) String newPassword) {}
