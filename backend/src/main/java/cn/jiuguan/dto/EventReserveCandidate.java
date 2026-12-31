package cn.jiuguan.dto;

/** 仅向本场管理人员提供可添加的战网 ID 和对应的玩家编号。 */
public record EventReserveCandidate(String playerId, String gameId) {}
