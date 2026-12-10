package cn.jiuguan.dto;

import java.util.List;

/** 管理目录分页。 */
public record AdminDirectory(List<AdminDirectoryEntry> entries, boolean hasNext) {}
