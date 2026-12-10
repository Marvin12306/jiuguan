package cn.jiuguan.mapper.model;

/** 加了行锁的车队关键字段，写操作前先读它来串行化。 */
public record LockedCar(Long captainId, Integer capacity, String status) {}
