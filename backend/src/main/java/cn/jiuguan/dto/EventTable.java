package cn.jiuguan.dto;

import java.util.List;

/** 一张桌。 */
public record EventTable(int number, int advanceCount, Integer advanceTotal, List<EventSeat> seats) {}
