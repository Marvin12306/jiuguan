package cn.jiuguan;

import cn.jiuguan.service.WechatReminderService;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/** 定时投递到点的微信订阅提醒。 */
@Component
class WechatReminderSchedule {
    private final WechatReminderService reminders;

    WechatReminderSchedule(WechatReminderService reminders) {
        this.reminders = reminders;
    }

    @Scheduled(fixedDelayString = "${JIUGUAN_WECHAT_REMINDER_INTERVAL_MS:30000}")
    void sendDue() {
        reminders.sendDue();
    }
}
