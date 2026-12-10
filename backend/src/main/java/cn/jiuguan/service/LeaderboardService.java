package cn.jiuguan.service;

import cn.jiuguan.common.Problems;
import cn.jiuguan.dto.LeaderboardPrivacy;
import cn.jiuguan.dto.LeaderboardRow;
import cn.jiuguan.entity.AppUser;
import cn.jiuguan.mapper.AppUserMapper;
import cn.jiuguan.mapper.LeaderboardMapper;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import java.util.List;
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

    public LeaderboardService(LeaderboardMapper boards, AppUserMapper users, AccountService accounts) {
        this.boards = boards;
        this.users = users;
        this.accounts = accounts;
    }

    @Transactional(readOnly = true)
    public List<LeaderboardRow> rankings(String mode) {
        return switch (mode) {
            case "casual" -> boards.selectCasual();
            case "competition" -> boards.selectCompetition();
            default -> throw Problems.of(HttpStatus.BAD_REQUEST, "请选择有效榜单");
        };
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
