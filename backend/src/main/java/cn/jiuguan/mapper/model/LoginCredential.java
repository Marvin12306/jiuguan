package cn.jiuguan.mapper.model;

/** 登录校验用的凭据行：密码哈希、账号状态和是否管理员。 */
public record LoginCredential(Long id, String passwordHash, String status, Boolean administrator) {}
