package cn.jiuguan.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record ModerationSubmit(@NotBlank @Size(max = 2000) String description) {}
