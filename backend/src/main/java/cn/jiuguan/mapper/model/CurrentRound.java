package cn.jiuguan.mapper.model;

/** 车队当前局（局号最大的一局）。 */
public record CurrentRound(Long id, Integer number, String status) {}
