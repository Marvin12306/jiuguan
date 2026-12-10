package cn.jiuguan.dto;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

/** 微信账号首次开通网页登录时设置的密码。 */
public record AccountWebPassword(@NotNull @Size(min = 10, max = 72) String password) {}
