package cn.jiuguan.dto;

/** 登录成功返回的令牌和有效期。 */
public record AccountSession(String token, long expiresInSeconds) {}
