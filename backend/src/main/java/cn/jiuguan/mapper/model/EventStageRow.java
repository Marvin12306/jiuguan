package cn.jiuguan.mapper.model;

import java.time.LocalDateTime;

/**
 * 赛事当前阶段。checkThreshold 只在决赛阶段有值，
 * 从规则版本的 JSON 里取，资格赛阶段为 null。
 */
public record EventStageRow(
    Long id,
    Long version,
    Integer number,
    Integer advanceTotal,
    Integer rotationEvery,
    Integer limit,
    Integer threshold,
    Integer checkThreshold,
    String status,
    LocalDateTime scheduledStart) {}
