package cn.jiuguan.dto;

import java.util.List;

/** 审计分页。hasNext 表示还有下一页。 */
public record AdminAuditPage(List<AdminAuditEntry> entries, boolean hasNext) {}
