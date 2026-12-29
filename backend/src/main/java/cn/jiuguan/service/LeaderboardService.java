package cn.jiuguan.service;

import cn.jiuguan.common.Problems;
import cn.jiuguan.dto.LeaderboardPrivacy;
import cn.jiuguan.dto.LeaderboardRow;
import cn.jiuguan.dto.PlayerBadges;
import cn.jiuguan.mapper.CommunitySeasonMapper;
import java.util.Objects;
import cn.jiuguan.entity.AppUser;
import cn.jiuguan.mapper.AppUserMapper;
import cn.jiuguan.mapper.LeaderboardMapper;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import java.util.List;
import java.util.stream.Collectors;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 积分榜与榜单隐私设置。
 *
 * <p>隐私开关是单表读写，走 {@link AppUserMapper} 的 BaseMapper；
 * 榜单本身是聚合加窗口函数，留在 XML 里。
 */
@Service
public class LeaderboardService {
    private final LeaderboardMapper boards;
    private final AppUserMapper users;
    private final AccountService accounts;

    private final CommunitySeasonMapper seasons;
    private final PlayerAchievementService achievements;

    public LeaderboardService(CommunitySeasonMapper seasons, PlayerAchievementService achievements,
                              LeaderboardMapper boards, AppUserMapper users, AccountService accounts) {
        this.seasons = seasons;
        this.achievements = achievements;
        this.boards = boards;
        this.users = users;
        this.accounts = accounts;
    }

    @Transactional(readOnly = true)
    public List<LeaderboardRow> rankings(String mode) {
        return entries(mode, null).stream()
            .map(row -> new LeaderboardRow(row.place(), row.name(), row.anonymous(), row.points(), row.games()))
            .toList();
    }

    private List<LeaderboardMapper.Entry> entries(String mode, Long viewer) {
        if (!List.of("casual", "competition", "hosting").contains(mode))
            throw Problems.of(HttpStatus.BAD_REQUEST, "请选择有效榜单");
        Long season = null;
        if (mode.equals("hosting")) {
            var history = seasons.seasons();
            // 尚未切季的初始 S1 使用已累计的完整对局。
            if (!history.isEmpty()) {
                season = history.stream().filter(row -> row.endsAt() == null)
                    .map(CommunitySeasonMapper.Season::id).findFirst().orElse(null);
                if (season == null) return List.of();
            }
        }
        return boards.ranked(mode, season, viewer);
    }

    public record Standing(long rank, String name, boolean anonymous, long points, long games,
                           Long gap, boolean mine, PlayerBadges badges) {}

    @Transactional(readOnly = true)
    public List<Standing> standings(String mode, String auth) {
        Long viewer = auth == null ? null : accounts.requirePlayer(auth).id();
        var rows = entries(mode, viewer);
        var visible = rows.stream().filter(row -> !row.anonymous())
            .map(row -> Long.toString(row.userId())).toList();
        var badges = mode.equals("hosting")
            ? achievements.badgesWithLeaders(visible, rows.stream().filter(row -> row.place() == 1)
                .map(LeaderboardMapper.Entry::userId).collect(Collectors.toSet()))
            : achievements.badges(visible, mode.equals("competition"));
        return rows.stream().map(row -> new Standing(row.place(), row.name(), row.anonymous(),
            row.points(), row.games(), row.gap(), Objects.equals(viewer, row.userId()),
            badges.get(Long.toString(row.userId())))).toList();
    }

    @Transactional(readOnly = true)
    public LeaderboardPrivacy privacy(String authorization) {
        long user = accounts.requirePlayer(authorization).id();
        AppUser row = users.selectById(user);
        if (row == null) throw Problems.of(HttpStatus.NOT_FOUND, "账号不存在");
        return new LeaderboardPrivacy(Boolean.TRUE.equals(row.getLeaderboardAnonymous()));
    }

    @Transactional
    public LeaderboardPrivacy update(String authorization, LeaderboardPrivacy input) {
        long user = accounts.requirePlayer(authorization).id();
        users.update(null, new LambdaUpdateWrapper<AppUser>()
            .eq(AppUser::getId, user)
            .set(AppUser::getLeaderboardAnonymous, input.anonymous()));
        return input;
    }
}
