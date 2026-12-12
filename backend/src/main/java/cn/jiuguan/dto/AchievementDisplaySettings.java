package cn.jiuguan.dto;

import java.util.List;

/** 成就展示设置。primary 是唯一公开展示的主成就，hidden 是玩家主动关闭的成就。 */
public record AchievementDisplaySettings(String primary, List<String> hidden) {
    public AchievementDisplaySettings {
        hidden = hidden == null ? List.of() : List.copyOf(hidden);
    }
}
