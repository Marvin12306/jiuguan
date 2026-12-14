package cn.jiuguan.controller;

import cn.jiuguan.dto.LeaderboardPrivacy;
import cn.jiuguan.dto.LeaderboardRow;
import cn.jiuguan.service.LeaderboardService;
import jakarta.validation.Valid;
import java.util.List;
import org.springframework.web.bind.annotation.*;

/** 积分榜接口。只做参数绑定与委派。 */
@RestController
@RequestMapping("/api/v1")
public class LeaderboardController {
    private final LeaderboardService boards;

    public LeaderboardController(LeaderboardService boards) {
        this.boards = boards;
    }

    @GetMapping("/leaderboards")
    public List<LeaderboardRow> rankings(@RequestParam(defaultValue = "casual") String mode) {
        return boards.rankings(mode);
    }

    @GetMapping("/leaderboards/standings")
    public List<LeaderboardService.Standing> standings(@RequestParam(defaultValue = "casual") String mode,
            @RequestHeader(value = "Authorization", required = false) String auth) {
        return boards.standings(mode, auth);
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
