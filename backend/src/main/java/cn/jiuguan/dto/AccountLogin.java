package cn.jiuguan.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

/** 网页登录。username 可以是登录名，也可以是带 # 的战网 ID。 */
public record AccountLogin(
    @NotBlank @Size(max = 100) String username,
    @NotNull @Size(min = 10, max = 72) String password) {}
