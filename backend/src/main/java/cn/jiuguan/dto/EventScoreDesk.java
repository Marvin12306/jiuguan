package cn.jiuguan.dto;

import java.util.List;

/** 成绩页的一张桌。complete 表示这一桌已经打完该打的局数。 */
public record EventScoreDesk(
    String id,
    int number,
    int nextGame,
    boolean complete,
    boolean waitingForTables,
    boolean open,
    boolean myTable,
    boolean canReplace,
    boolean canConfirm,
    List<EventScoreSeat> seats, String scorecardVersion) {}
