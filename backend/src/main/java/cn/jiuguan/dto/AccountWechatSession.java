package cn.jiuguan.dto;

/**
 * 微信换票结果。token 为空表示流程没走完：
 * needsGameId 表示要补战网 ID，needsPassword 表示要用原账号密码确认绑定。
 */
public record AccountWechatSession(String token, boolean needsGameId, boolean needsPassword) {}
