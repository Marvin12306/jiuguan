package cn.jiuguan.service;

import cn.jiuguan.dto.AchievementPresentation;

import cn.jiuguan.dto.PlayerAchievements;
import cn.jiuguan.dto.AchievementDisplaySettings;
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
    private final CommunitySeasonService seasons;
    private final PlayerAchievementService achievements;

    public PlayerStatisticsService(PlayerStatisticsMapper statistics, AccountService accounts,
                                   PlayerAchievementService achievements, CommunitySeasonService seasons) {
        this.seasons = seasons;
        this.statistics = statistics;
        this.accounts = accounts;
        this.achievements = achievements;
    }

    public record StatSeason(String id, String name, boolean current) {}

    public List<StatSeason> statSeasons(String authorization) {
        accounts.requirePlayer(authorization);
        return seasons.list().stream()
            .map(row -> new StatSeason(row.id(), row.name(), row.endsAt() == null))
            .toList();
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public PlayerStatisticsView view(String authorization, String season) {
        long player = accounts.requirePlayer(authorization).id();
        var selected = seasons.resolve(season);
        long carsHosted = statistics.countHostedRounds(player, selected);
        var row = statistics.selectSummary(player, selected);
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

    public void setAchievementDisplay(String authorization, AchievementDisplaySettings settings) {
        achievements.setDisplay(accounts.requirePlayer(authorization).id(), settings);
    }

    public void setPresentation(String authorization, AchievementPresentation preference) {
        achievements.setPresentation(accounts.requirePlayer(authorization).id(), preference);
    }
}
