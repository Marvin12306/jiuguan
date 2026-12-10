package cn.jiuguan.dto;

import com.fasterxml.jackson.annotation.JsonInclude;

/** 个人页成就。goldenDriver 与 belowMao 为假时不出现在响应里。 */
public record PlayerAchievements(PlayerStreakSet casual, PlayerStreakSet competition,
                                 @JsonInclude(JsonInclude.Include.NON_DEFAULT) boolean goldenDriver,
                                 @JsonInclude(JsonInclude.Include.NON_DEFAULT) boolean belowMao) {}
