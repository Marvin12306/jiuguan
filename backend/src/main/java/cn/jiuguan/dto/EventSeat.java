package cn.jiuguan.dto;

/**
 * 桌位。advanced 为空表示该桌还没结算，前端据此显示「待定」而不是「未晋级」。
 */
public record EventSeat(
    int number,
    String displayName,
    Boolean advanced,
    String playerId,
    boolean replacement,
    String teamName,
    boolean captain) {}
