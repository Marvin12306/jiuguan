package cn.jiuguan;

import cn.jiuguan.service.WebReminderService;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/** 定时扫描满员车队和刚开赛的赛事，把提醒写进收件箱。 */
@Component
@ConditionalOnProperty(name = "jiuguan.surface", havingValue = "player", matchIfMissing = true)
class WebReminderSchedule {
    private final WebReminderService reminders;

    WebReminderSchedule(WebReminderService reminders) {
        this.reminders = reminders;
    }

    @Scheduled(fixedDelayString = "${jiuguan.web-reminders.scan-ms:5000}")
    void recordReminders() {
        reminders.recordReminders();
    }
}
