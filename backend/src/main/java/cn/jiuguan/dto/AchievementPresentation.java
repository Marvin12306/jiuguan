package cn.jiuguan.dto;

import cn.jiuguan.achievement.CrownViews;
import java.util.List;
import java.util.Set;

/** A preference never grants an achievement. Resolve only against the public badges for this surface. */
public record AchievementPresentation(Boolean visible, Boolean primaryVisible, String background) {
    private static final List<String> EXTRA_ORDER = List.of("runnerUp","rollerCoaster","allRanks");
    private static final Set<String> BACKGROUNDS = Set.of("auto","none","sponsor","king","goldenDriver",
        "runnerUp","rollerCoaster","allRanks");

    public boolean validUpdate() {
        if (background != null && !BACKGROUNDS.contains(background)) return false;
        return background != null || visible != null || primaryVisible != null;
    }

    public String resolve(int wins, int eighths, boolean driver, CrownViews.Badge crown, Integer sponsorPlace) {
        if (!visible || "none".equals(background)) return "none";
        boolean sponsor = sponsorPlace != null && sponsorPlace >= 1 && sponsorPlace <= 3;
        if ("sponsor".equals(background) && sponsor) return "sponsor";
        boolean king = crown != null && crown.king();
        if ("king".equals(background) && king) return "king";
        if ("goldenDriver".equals(background) && driver) return "goldenDriver";
        if (crown != null && EXTRA_ORDER.contains(background) && crown.medals().containsKey(background)) return background;
        if (crown != null && crown.main() != null) return crown.main();
        if (wins > 0) return "wins";
        if (eighths > 0) return "eighths";
        if (king) return "king";
        if (crown != null) {
            for (var key : EXTRA_ORDER) if (crown.medals().containsKey(key)) return key;
        }
        if (driver) return "goldenDriver";
        return sponsor ? "sponsor" : "none";
    }
}
