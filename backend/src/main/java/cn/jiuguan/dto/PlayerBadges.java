package cn.jiuguan.dto;

import com.fasterxml.jackson.annotation.JsonInclude;

/**
 * 挂在车队、赛事成员名单位置上的公开成就徽章。
 * wins / eighths 是已解锁的档位；goldenDriver 与 belowMao 为假时不出现在响应里。
 */
public record PlayerBadges(int wins, int eighths,
                           @JsonInclude(JsonInclude.Include.NON_DEFAULT) boolean goldenDriver,
                           @JsonInclude(JsonInclude.Include.NON_DEFAULT) boolean belowMao,
                           @JsonInclude(JsonInclude.Include.NON_NULL) Integer sponsorPlace,
                           @JsonInclude(JsonInclude.Include.NON_NULL) cn.jiuguan.achievement.CrownViews.Badge crown,
                           String background) {}
