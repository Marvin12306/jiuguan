package cn.jiuguan.dto;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;

/**
 * 登记本局名次。
 *
 * <p>version 为空表示尚未升级的旧版小程序：兼容窗口内照常登记，不做版本比对。
 * 网页端和新版小程序必须带版本号，版本落后时会被拒绝。
 */
public record EventScoreReport(@NotNull @Min(1) @Max(8) Integer rank, @Min(0) Long version) {}
