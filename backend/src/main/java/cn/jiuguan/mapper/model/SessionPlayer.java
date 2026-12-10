package cn.jiuguan.mapper.model;

/** 会话反查出来的登录者。 */
public record SessionPlayer(Long id, String displayName, String gameId, Boolean platformAdmin) {}
