package cn.jiuguan.service;

import cn.jiuguan.dto.PlayerAchievements;
import cn.jiuguan.dto.PlayerPerformance;
import cn.jiuguan.dto.PlayerStatisticsView;
import cn.jiuguan.mapper.PlayerStatisticsMapper;
import java.util.List;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

@Service
public class PlayerStatisticsService {
    private final PlayerStatisticsMapper statistics;
    private final AccountService accounts;
    private final PlayerAchievementService achievements;

    public PlayerStatisticsService(PlayerStatisticsMapper statistics, AccountService accounts,
                                   PlayerAchievementService achievements) {
        this.statistics = statistics;
        this.accounts = accounts;
        this.achievements = achievements;
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public PlayerStatisticsView view(String authorization) {
        long player = accounts.requirePlayer(authorization).id();
        long carsHosted = statistics.selectCompletedCarsByCaptain(List.of(player)).stream()
            .findFirst().map(row -> row.total()).orElse(0L);
        var row = statistics.selectSummary(player);
        return new PlayerStatisticsView(row.carsJoined(), row.eventsPlayed(), carsHosted,
            new PlayerPerformance(row.casualGames(), row.casualPoints(), row.casualWins(), row.casualTopFour()),
            new PlayerPerformance(row.competitionGames(), row.competitionPoints(), row.competitionWins(),
                row.competitionTopFour()),
            achievements.personal(player, false));
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public PlayerAchievements achievementView(String authorization) {
        return achievements.personal(accounts.requirePlayer(authorization).id(), true);
    }
    public void setHiddenAchievements(String authorization, java.util.List<String> hidden) {
        achievements.setHidden(accounts.requirePlayer(authorization).id(), hidden);
    }
}
