package cn.jiuguan.mapper.model;

import java.time.LocalDateTime;

/** 管理目录的一行。三种资源用同一组列名，来源在 XML 里按 resource 分支。 */
public record AdminDirectoryRow(
    String id,
    String name,
    String relatedName,
    String status,
    LocalDateTime createdAt,
    String username,
    Boolean webPassword,
    Boolean wechatBound) {}
