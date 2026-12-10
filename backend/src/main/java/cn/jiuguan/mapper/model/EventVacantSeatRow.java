package cn.jiuguan.mapper.model;

/** 弃权补位前读到的在座信息。 */
public record EventVacantSeatRow(Long draw, Integer number, Long registration, String name) {}
