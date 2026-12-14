package cn.jiuguan.dto;

import java.util.List;

/**
 * 成绩页的桌位。rank 只对主办方和同桌选手可见，其他人拿到 null。
 * occupiedRanks 是本局已被别人占掉的名次，前端据此置灰。
 */
public record EventScoreSeat(
    String id,
    String name,
    String playerId,
    Integer rank,
    Long version,
    boolean editable,
    boolean mine,
    boolean onCheck,
    List<Integer> occupiedRanks,
    String teamName,
    boolean captain) {}
