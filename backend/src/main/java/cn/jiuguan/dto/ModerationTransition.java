package cn.jiuguan.dto;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

public record ModerationTransition(
    @NotNull @Pattern(regexp = "investigating|resolved|dismissed") String status,
    @Size(max = 2000) String resolution) {}
