package cn.jiuguan.controller;

import cn.jiuguan.dto.PlayerAchievements;
import cn.jiuguan.dto.PlayerStatisticsView;
import cn.jiuguan.dto.AchievementDisplaySettings;
import cn.jiuguan.dto.AchievementPresentation;
import cn.jiuguan.service.PlayerStatisticsService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.http.HttpStatus;
import java.util.List;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** 个人统计接口。只做参数绑定与委派。 */
@RestController
@RequestMapping("/api/v1/me")
public class PlayerStatisticsController {
    private final PlayerStatisticsService statistics;

    public PlayerStatisticsController(PlayerStatisticsService statistics) {
        this.statistics = statistics;
    }

    @GetMapping("/stats/seasons")
    public List<PlayerStatisticsService.StatSeason> seasons(
            @RequestHeader(value = "Authorization", required = false) String auth) {
        return statistics.statSeasons(auth);
    }

    @GetMapping("/stats")
    public PlayerStatisticsView view(@RequestHeader(value = "Authorization", required = false) String auth,
                                     @RequestParam(defaultValue = "current") String season) {
        return statistics.view(auth, season);
    }

    @GetMapping("/achievements")
    public PlayerAchievements achievements(@RequestHeader(value = "Authorization", required = false) String auth) {
        return statistics.achievementView(auth);
    }
    @PutMapping("/achievements/visibility")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void setHiddenAchievements(@RequestHeader(value = "Authorization", required = false) String auth,
                                      @RequestBody List<String> hidden) {
        statistics.setHiddenAchievements(auth, hidden);
    }

    @PutMapping("/achievements/display")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void setAchievementDisplay(@RequestHeader(value = "Authorization", required = false) String auth,
                                      @RequestBody AchievementDisplaySettings settings) {
        statistics.setAchievementDisplay(auth, settings);
    }

    @PutMapping("/achievements/presentation")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void setPresentation(@RequestHeader(value = "Authorization", required = false) String auth,
                                @RequestBody AchievementPresentation preference) {
        statistics.setPresentation(auth,preference);
    }
}
