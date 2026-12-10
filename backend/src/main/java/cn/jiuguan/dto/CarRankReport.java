package cn.jiuguan.dto;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;

/** 登记本局名次。 */
public record CarRankReport(@NotNull @Min(1) @Max(8) Integer rank, @NotNull @Min(0) Long version) {}
