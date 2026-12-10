package cn.jiuguan.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/** 运营重置普通玩家的网页密码。 */
public record AdminResetPassword(
    @NotBlank @Size(min = 10, max = 72) String newPassword,
    @NotBlank @Size(max = 500) String reason) {}
