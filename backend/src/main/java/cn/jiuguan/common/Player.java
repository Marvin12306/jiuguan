package cn.jiuguan.common;

/**
 * 当前登录者。跨模块传递用，不直接作为 HTTP 响应体。
 * gameId 为空表示还没登记国服游戏 ID。
 */
public record Player(long id, String displayName, String gameId, boolean platformAdmin) {}
