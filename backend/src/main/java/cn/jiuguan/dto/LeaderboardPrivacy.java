package cn.jiuguan.dto;

import jakarta.validation.constraints.NotNull;

/** 榜单隐私设置。 */
public record LeaderboardPrivacy(@NotNull Boolean anonymous) {}
