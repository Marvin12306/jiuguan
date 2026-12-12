package cn.jiuguan.controller;

import cn.jiuguan.dto.LeaderboardPrivacy;
import cn.jiuguan.dto.LeaderboardRow;
import cn.jiuguan.service.LeaderboardService;
import cn.jiuguan.service.CommunitySeasonService;
import jakarta.validation.Valid;
import java.util.List;
import org.springframework.web.bind.annotation.*;

/** 积分榜接口。只做参数绑定与委派。 */
@RestController
@RequestMapping("/api/v1")
public class LeaderboardController {
    private final LeaderboardService boards;
    private final CommunitySeasonService seasons;

    public LeaderboardController(LeaderboardService boards, CommunitySeasonService seasons) {
        this.boards = boards;
        this.seasons = seasons;
    }

    @GetMapping("/leaderboards")
    public List<LeaderboardRow> rankings(@RequestParam(defaultValue = "casual") String mode,
                                         @RequestParam(required = false) String season) {
        return mode.equals("hosting") ? seasons.hostedRankings(season) : boards.rankings(mode);
    }

    @GetMapping("/me/leaderboard-privacy")
    public LeaderboardPrivacy privacy(@RequestHeader(value = "Authorization", required = false) String auth) {
        return boards.privacy(auth);
    }

    @PutMapping("/me/leaderboard-privacy")
    public LeaderboardPrivacy update(@RequestHeader(value = "Authorization", required = false) String auth,
                                     @Valid @RequestBody LeaderboardPrivacy input) {
        return boards.update(auth, input);
    }
}
