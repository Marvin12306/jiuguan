package cn.jiuguan.controller;

import cn.jiuguan.dto.PlayerStatisticsView;
import cn.jiuguan.service.PlayerStatisticsService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** 个人统计接口。只做参数绑定与委派。 */
@RestController
@RequestMapping("/api/v1/me/stats")
public class PlayerStatisticsController {
    private final PlayerStatisticsService statistics;

    public PlayerStatisticsController(PlayerStatisticsService statistics) {
        this.statistics = statistics;
    }

    @GetMapping
    public PlayerStatisticsView view(@RequestHeader(value = "Authorization", required = false) String auth) {
        return statistics.view(auth);
    }
}
