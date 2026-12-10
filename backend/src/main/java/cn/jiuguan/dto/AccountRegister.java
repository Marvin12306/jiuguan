package cn.jiuguan.dto;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/** 网页注册。gameId 可留空，之后再登记。 */
public record AccountRegister(
    @Pattern(regexp = "[a-zA-Z0-9_]{4,40}") @NotNull String username,
    String gameId,
    @NotNull @Size(min = 10, max = 72) String password) {}
