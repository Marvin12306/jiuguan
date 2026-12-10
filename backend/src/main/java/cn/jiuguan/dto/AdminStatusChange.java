package cn.jiuguan.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/** 变更玩家状态。closed 只能由账号自己注销产生，运营不能通过这个入口设置。 */
public record AdminStatusChange(
    @NotBlank @Pattern(regexp = "active|restricted") String status,
    @NotBlank @Size(max = 500) String reason) {}
