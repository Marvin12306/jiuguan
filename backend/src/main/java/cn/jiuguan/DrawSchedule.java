package cn.jiuguan;

import cn.jiuguan.service.EventDrawService;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * 报名截止后自动抽签。每个赛事单独 try/catch，一个失败不影响后面的。
 */
@Component
class DrawSchedule {
    private final EventDrawService draws;

    DrawSchedule(EventDrawService draws) {
        this.draws = draws;
    }

    @Scheduled(fixedDelayString = "${JIUGUAN_DRAW_INTERVAL_MS:5000}")
    void scan() {
        for (long id : draws.dueEvents()) {
            try {
                draws.closeAndDraw(id);
            } catch (RuntimeException error) {
                LoggerFactory.getLogger(DrawSchedule.class).error("赛事 {} 截止抽签失败", id, error);
            }
        }
    }
}
