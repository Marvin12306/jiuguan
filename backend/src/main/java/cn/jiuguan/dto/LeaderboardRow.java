package cn.jiuguan.dto;

/** 榜单一行。匿名玩家只暴露「匿名玩家」，不返回真实昵称。 */
public record LeaderboardRow(long rank, String name, boolean anonymous, long points, long games) {}
