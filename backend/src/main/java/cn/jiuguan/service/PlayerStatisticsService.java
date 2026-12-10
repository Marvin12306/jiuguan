package cn.jiuguan.service;

import cn.jiuguan.dto.PlayerAchievements;
import cn.jiuguan.dto.PlayerBadges;
import cn.jiuguan.dto.PlayerPerformance;
import cn.jiuguan.dto.PlayerStatisticsView;
import cn.jiuguan.dto.PlayerStreak;
import cn.jiuguan.dto.PlayerStreakSet;
import cn.jiuguan.mapper.PlayerStatisticsMapper;
import cn.jiuguan.mapper.model.PlayerPlacementRow;
import cn.jiuguan.mapper.model.PlayerSummaryRow;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

/**
 * 个人统计与成就。
 *
 * <p>成就靠「按时间顺序逐局累计」算出来，所以数据库只负责按顺序交出每局名次，
 * 累计和档位判断都在这里。
 */
@Service
public class PlayerStatisticsService {
    private static final int[] STREAK_GOALS = {2, 3, 5};
    private static final int GOLDEN_DRIVER_GOAL = 10;
    /** 「低于小毛」成就参照的战网 ID。留空即关闭该成就，避免把真人 ID 写死在源码里。 */
    private final String maoGameId;

    private final PlayerStatisticsMapper statistics;
    private final AccountService accounts;

    public PlayerStatisticsService(PlayerStatisticsMapper statistics, AccountService accounts,
                                   @Value("${jiuguan.achievements.below-mao-game-id:}") String maoGameId) {
        this.statistics = statistics;
        this.accounts = accounts;
        this.maoGameId = maoGameId == null ? "" : maoGameId.strip();
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public PlayerStatisticsView view(String authorization) {
        long player = accounts.requirePlayer(authorization).id();
        String playerId = Long.toString(player);
        List<String> ids = List.of(playerId);
        long carsHosted = completedCarsByCaptain(ids).getOrDefault(playerId, 0L);
        PlayerAchievements achievements = new PlayerAchievements(
            achievements(ids, false).get(playerId),
            achievements(ids, true).get(playerId),
            carsHosted >= GOLDEN_DRIVER_GOAL,
            belowMao(ids).contains(playerId));
        PlayerSummaryRow row = statistics.selectSummary(player);
        return new PlayerStatisticsView(row.carsJoined(), row.eventsPlayed(), carsHosted,
            new PlayerPerformance(row.casualGames(), row.casualPoints(), row.casualWins(), row.casualTopFour()),
            new PlayerPerformance(row.competitionGames(), row.competitionPoints(), row.competitionWins(),
                row.competitionTopFour()),
            achievements);
    }

    /**
     * 车队、赛事成员名单上挂的公开徽章。只给有成就的人返回条目，键是用户 ID 字符串。
     *
     * @param competition 为真时按竞技局算，且不发「金牌司机」（那是休闲局的成就）
     */
    @Transactional(readOnly = true)
    public Map<String, PlayerBadges> publicBadges(List<String> ids, boolean competition) {
        Map<String, PlayerBadges> badges = new HashMap<>();
        Map<String, Long> hosted = competition ? Map.of() : completedCarsByCaptain(ids);
        Set<String> belowMao = belowMao(ids);
        achievements(ids, competition).forEach((id, streaks) -> {
            int wins = streaks.wins().unlockedAt();
            int eighths = streaks.eighths().unlockedAt();
            boolean goldenDriver = hosted.getOrDefault(id, 0L) >= GOLDEN_DRIVER_GOAL;
            boolean earnedBelowMao = belowMao.contains(id);
            if (wins > 0 || eighths > 0 || goldenDriver || earnedBelowMao) {
                badges.put(id, new PlayerBadges(wins, eighths, goldenDriver, earnedBelowMao));
            }
        });
        return badges;
    }

    private Set<String> belowMao(List<String> ids) {
        if (ids.isEmpty() || maoGameId.isEmpty()) return Set.of();
        return Set.copyOf(statistics.selectBelowMao(toLongs(ids), maoGameId));
    }

    private Map<String, Long> completedCarsByCaptain(List<String> ids) {
        if (ids.isEmpty()) return Map.of();
        Map<String, Long> completed = new HashMap<>();
        statistics.selectCompletedCarsByCaptain(toLongs(ids))
            .forEach(row -> completed.put(row.captainId(), row.total()));
        return completed;
    }

    private Map<String, PlayerStreakSet> achievements(List<String> ids, boolean competition) {
        if (ids.isEmpty()) return Map.of();
        Map<String, AchievementCounter> counters = new HashMap<>();
        ids.forEach(id -> counters.put(id, new AchievementCounter()));
        List<PlayerPlacementRow> placements = competition
            ? statistics.selectCompetitionPlacements(toLongs(ids))
            : statistics.selectCasualPlacements(toLongs(ids));
        placements.forEach(row -> counters.get(row.userId()).record(row.placement()));
        Map<String, PlayerStreakSet> results = new HashMap<>();
        counters.forEach((id, counter) -> results.put(id, counter.result()));
        return results;
    }

    private static List<Long> toLongs(List<String> ids) {
        return ids.stream().map(Long::valueOf).toList();
    }

    /** 连续计数：当前连击断掉就归零，同时记住历史最长。 */
    private static final class StreakCounter {
        private long current;
        private long best;

        void record(boolean matched) {
            current = matched ? current + 1 : 0;
            best = Math.max(best, current);
        }

        PlayerStreak result() {
            int unlockedAt = 0;
            for (int goal : STREAK_GOALS) {
                if (current < goal) return new PlayerStreak(current, best, unlockedAt, goal);
                unlockedAt = goal;
            }
            return new PlayerStreak(current, best, unlockedAt, null);
        }
    }

    /** 一类玩法下的两条成就线：吃鸡和第八。 */
    private static final class AchievementCounter {
        private final StreakCounter wins = new StreakCounter();
        private final StreakCounter eighths = new StreakCounter();

        void record(int rank) {
            wins.record(rank == 1);
            eighths.record(rank == 8);
        }

        PlayerStreakSet result() {
            return new PlayerStreakSet(wins.result(), eighths.result());
        }
    }
}
