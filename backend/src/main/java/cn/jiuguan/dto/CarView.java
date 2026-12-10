package cn.jiuguan.dto;

import java.time.Instant;

/** 车队列表与详情里的车队信息。 */
public record CarView(
    String id,
    String captainId,
    String title,
    String notes,
    String voicePreference,
    Instant startsAt,
    int capacity,
    String status,
    int memberCount) {}
