package cn.jiuguan.dto;

import jakarta.validation.constraints.NotNull;

/** 锁车（true）或开放招募（false）。 */
public record CarRecruitmentRequest(@NotNull Boolean locked, Long roundId, String carVersion) {}
