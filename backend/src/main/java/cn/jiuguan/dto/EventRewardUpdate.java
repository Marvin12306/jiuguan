package cn.jiuguan.dto;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/** 登记发放状态。 */
public record EventRewardUpdate(
    @NotNull @Pattern(regexp = "issued|exception|pending") String status,
    @Size(max = 1000) String note) {}
