package cn.jiuguan.dto;

import java.util.List;

/** 一轮抽签的结果。 */
public record EventDrawRound(int number, boolean complete, List<EventTable> tables) {}
