package cn.jiuguan.dto;

import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/** 报名时的选队：二选一，给 teamId 加入已有战队，或给 teamName 新建战队。 */
public record EventJoin(
    @Pattern(regexp = "[1-9][0-9]{0,17}") String teamId,
    @Size(max = 40) String teamName) {}
