package cn.jiuguan.dto;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;

public record EventScoreReport(@NotNull @Min(1) @Max(8) Integer rank, @NotNull @Min(0) Long version) {}
