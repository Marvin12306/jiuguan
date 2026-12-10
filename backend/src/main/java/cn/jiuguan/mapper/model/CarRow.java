package cn.jiuguan.mapper.model;

import java.time.LocalDateTime;

/** 车队列表与详情里的车队行，附带当前在车人数。 */
public record CarRow(
    String id,
    String captainId,
    String title,
    String notes,
    String voicePreference,
    LocalDateTime startsAt,
    Integer capacity,
    String status,
    Integer memberCount) {}
