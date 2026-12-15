package cn.jiuguan.dto;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.time.Instant;
import java.util.Map;

/**
 * 发布赛事。instantEvent 为真或不填开赛时间时，按即时赛处理：报满即开。
 *
 * <p>初始奖金来源 initialPrizeSource：organizer（主办方承诺，默认）、sponsor（标注赞助商）、
 * pool（公共奖金池划拨）。选 sponsor 时必须填赞助商名称；选 pool 时由运营确认后才计入奖池。
 */
public record EventCreate(
    @NotBlank @Size(max = 160) String title,
    @NotNull @Min(8) @Max(256) Integer capacity,
    Instant signupClosesAt,
    Instant startsAt,
    @NotNull @Min(1) Integer templateId,
    @NotBlank @Size(max = 8000) String instructions,
    @Min(0) Long initialFen,
    @Pattern(regexp = "organizer|sponsor|pool") String initialPrizeSource,
    @Size(max = 160) String initialSponsor,
    Instant signupOpensAt,
    Boolean instantEvent,
    @Size(max = 31) Map<Integer, Instant> roundStartsAt,
    String seatingMode,
    @Min(1) @Max(8) Integer firstRoundTeamLimit) {}
