package cn.jiuguan.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.time.Instant;

/** 修改赛事标题、说明和两个时间。expectedVersion 用于乐观锁，填了就必须对得上。 */
public record EventEditRequest(
    @NotBlank @Size(max = 160) String title,
    @NotBlank @Size(max = 8000) String instructions,
    Instant signupClosesAt,
    Instant startsAt,
    @NotBlank @Size(max = 500) String reason,
    @Pattern(regexp = "[0-9a-f-]{36}") String expectedVersion) {}
