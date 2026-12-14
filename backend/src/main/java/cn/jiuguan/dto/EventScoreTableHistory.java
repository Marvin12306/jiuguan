package cn.jiuguan.dto;

import java.util.List;

/** 已确认对局的历史：某阶段某桌的完整排名。 */
public record EventScoreTableHistory(int stage, int table, int advanceCount, Integer advanceTotal, List<EventScoreTableStanding> standings) {}
