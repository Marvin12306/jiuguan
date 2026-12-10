package cn.jiuguan.controller;

import cn.jiuguan.dto.WechatReminderOption;
import cn.jiuguan.service.WechatReminderService;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

/** 微信订阅提醒接口。只做参数绑定与委派。 */
@RestController
@RequestMapping("/api/v1")
public class WechatReminderController {
    private final WechatReminderService reminders;

    public WechatReminderController(WechatReminderService reminders) {
        this.reminders = reminders;
    }

    @GetMapping("/cars/{id}/wechat-reminder")
    public WechatReminderOption option(@PathVariable long id,
                                       @RequestHeader(value = "Authorization", required = false) String auth) {
        return reminders.option(id, auth);
    }

    @PostMapping("/cars/{id}/wechat-reminder")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void subscribe(@PathVariable long id,
                          @RequestHeader(value = "Authorization", required = false) String auth) {
        reminders.subscribe(id, auth);
    }

    @GetMapping("/events/{id}/wechat-reminder")
    public WechatReminderOption eventOption(@PathVariable long id,
                                            @RequestHeader(value = "Authorization", required = false) String auth) {
        return reminders.eventOption(id, auth);
    }

    @PostMapping("/events/{id}/wechat-reminder")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void subscribeToEvent(@PathVariable long id,
                                 @RequestHeader(value = "Authorization", required = false) String auth) {
        reminders.subscribeToEvent(id, auth);
    }
}
