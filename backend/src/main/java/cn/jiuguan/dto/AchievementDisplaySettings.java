package cn.jiuguan.dto;

import java.util.List;

/** 仅从王冠主成就切回连冠、连八时传 replaceCrownSeason。旧客户端和其他开关不影响王冠。 */
public record AchievementDisplaySettings(String primary, List<String> hidden, String replaceCrownSeason) {
    public AchievementDisplaySettings(String primary, List<String> hidden) {
        this(primary, hidden, null);
    }

    public AchievementDisplaySettings {
        hidden = hidden == null ? List.of() : List.copyOf(hidden);
    }
}
