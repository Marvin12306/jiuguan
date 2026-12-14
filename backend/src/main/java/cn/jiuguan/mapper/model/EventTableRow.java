package cn.jiuguan.mapper.model;

/** 阶段里的桌。advanceCount 为 0 表示无单桌配额（不打晋级）。 */
public record EventTableRow(Long id, Integer number, Integer advanceCount) {}
