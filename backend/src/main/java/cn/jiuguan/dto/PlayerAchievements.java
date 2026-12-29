package cn.jiuguan.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.util.List;
import com.fasterxml.jackson.annotation.JsonProperty;

/** 连冠、连八采用合并战绩。旧客户端仍可从原有字段读取同一进度。 */
public record PlayerAchievements(PlayerStreakSet streaks,
                                 @JsonInclude(JsonInclude.Include.NON_DEFAULT) boolean goldenDriver,
                                 @JsonInclude(JsonInclude.Include.NON_DEFAULT) boolean belowMao,
                                 String activeSeason,
                                 Integer sponsorPlace,
                                 List<String> hidden,
                                 String primary,
                                 AchievementPresentation presentation,
                                 List<ArchivedSeason> history) {
    public record ArchivedSeason(String id, String name, int wins, int eighths) {}
    @JsonProperty("casual")
    public PlayerStreakSet casual() { return streaks; }

    @JsonProperty("competition")
    public PlayerStreakSet competition() { return streaks; }
}
