package cn.jiuguan.dto;

import java.util.List;

/** 运营后台的车队详情：详情加逐局历史。 */
public record AdminCarRecord(CarDetail detail, List<CarHistoryView> history) {}
