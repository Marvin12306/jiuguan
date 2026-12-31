package cn.jiuguan.dto;

/** 玩家自己的账号信息。 */
public record AccountProfile(String id, String displayName, String gameId, boolean platformAdmin,
                             boolean canCreateCar) {}
