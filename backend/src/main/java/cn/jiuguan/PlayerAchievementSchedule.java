package cn.jiuguan;

import cn.jiuguan.service.PlayerAchievementService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

@Component
class PlayerAchievementSchedule {
    private static final Logger LOG = LoggerFactory.getLogger(PlayerAchievementSchedule.class);
    private final PlayerAchievementService achievements;

    PlayerAchievementSchedule(PlayerAchievementService achievements) {
        this.achievements = achievements;
    }

    @Scheduled(fixedDelayString = "${JIUGUAN_ACHIEVEMENT_RECONCILE_INTERVAL_MS:5000}")
    void reconcile() {
        for (long user : achievements.pendingPlayers()) {
            try {
                achievements.reconcile(user);
            } catch (RuntimeException error) {
                LOG.warn("玩家 {} 的成就补算失败，将重试", user, error);
            }
        }
    }
}
