package cn.jiuguan.dto;

import jakarta.validation.constraints.Size;

/** 登记赞助退款备注。 */
public record EventRefundRequest(@Size(max = 500) String note) {}
