package cn.jiuguan.mapper.model;

/** 选手的一局名次，按时间顺序返回，服务层据此算连胜。 */
public record PlayerPlacementRow(String userId, int placement) {}
