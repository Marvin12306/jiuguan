package cn.jiuguan.mapper.model;

/**
 * 写操作前读到的赛事关键字段。
 * registrationOpen / prizeClosed / registrationPending 是数据库侧按当前时间算出来的布尔值，
 * 不落库，所以必须在这里取，不能靠实体字段。
 */
public record LockedEvent(
    Long organizer,
    Integer capacity,
    String status,
    Boolean registrationOpen,
    Boolean prizeClosed,
    Boolean registrationPending,
    String teamMode,
    Integer teamSize,
    Boolean instantEvent) {}
