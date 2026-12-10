package cn.jiuguan.controller;

import cn.jiuguan.dto.WebReminderInbox;
import cn.jiuguan.service.WebReminderService;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

/** 站内提醒接口，只在玩家端进程里注册。只做参数绑定与委派。 */
@RestController
@ConditionalOnProperty(name = "jiuguan.surface", havingValue = "player", matchIfMissing = true)
public class WebReminderController {
    private final WebReminderService reminders;

    public WebReminderController(WebReminderService reminders) {
        this.reminders = reminders;
    }

    @GetMapping("/api/v1/me/web-reminders")
    public WebReminderInbox reminders(@RequestParam(defaultValue = "false") boolean recent,
                                      @RequestParam(defaultValue = "false") boolean unreadOnly,
                                      @RequestParam(defaultValue = "1") int page,
                                      @RequestHeader(value = "Authorization", required = false) String auth) {
        return reminders.inbox(recent, unreadOnly, page, auth);
    }

    @PutMapping("/api/v1/me/web-reminders/{id}/read")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void markRead(@PathVariable long id,
                         @RequestHeader(value = "Authorization", required = false) String auth) {
        reminders.markRead(id, auth);
    }

    @PutMapping("/api/v1/me/web-reminders/read")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void markAllRead(@RequestHeader(value = "Authorization", required = false) String auth) {
        reminders.markAllRead(auth);
    }
}
