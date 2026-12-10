package cn.jiuguan.dto;

import cn.jiuguan.PlayerStatistics;
import java.time.Instant;
import java.util.List;
import java.util.Map;

/** 车队详情。 */
public record CarDetail(
    CarView car,
    List<CarMemberView> members,
    CarRoundView currentRound,
    List<CarScoreView> scores,
    boolean scoringEnabled,
    Map<String, PlayerStatistics.Badges> achievementBadges,
    boolean automaticallyDisbanded,
    Instant autoConfirmAt,
    boolean autoConfirmedAndDisbanded) {}
