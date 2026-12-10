package cn.jiuguan.dto;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/** 新增一项奖励。现金填金额，实物填名称和数量，两者互斥。 */
public record EventRewardCreate(
    @NotNull @Min(1) @Max(8) Integer rank,
    @NotNull @Pattern(regexp = "cash|goods") String kind,
    @Min(1) @Max(100000000) Long amountFen,
    @Size(max = 160) String goodsName,
    @Min(1) @Max(10000) Integer quantity,
    @Size(max = 160) String sponsor) {}
