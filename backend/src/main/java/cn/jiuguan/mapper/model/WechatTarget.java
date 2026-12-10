package cn.jiuguan.mapper.model;

/**
 * 按战网 ID 找到的账号，用于微信绑定。
 * passwordHash 为空表示该账号没有网页密码，无法通过密码绑定。
 */
public record WechatTarget(Long id, String status, String passwordHash, Boolean linked) {}
