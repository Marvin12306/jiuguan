package cn.jiuguan.dto;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.time.Instant;

/** 发车请求。标题留空时由服务端用当日车号补一个。 */
public record CarCreate(
    @Size(max = 160) String title,
    @Size(max = 4000) String notes,
    @Pattern(regexp = "any|preferred|off") String voicePreference,
    Instant startsAt,
    @Min(2) @Max(8) Integer capacity) {}
