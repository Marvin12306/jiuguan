package cn.jiuguan.dto;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

/** 登记追加赞助。requestKey 是幂等键，同一玩家同一赛事内不可复用不同金额。 */
public record EventSponsorRequest(
    @NotNull @Min(1) @Max(100000000) Long amountFen,
    Boolean anonymous,
    @Size(max = 500) String note,
    @NotBlank @Size(max = 100) String requestKey) {}
