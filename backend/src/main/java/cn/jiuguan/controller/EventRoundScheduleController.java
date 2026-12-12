package cn.jiuguan.controller;

import cn.jiuguan.service.AccountService;
import cn.jiuguan.service.EventRoundScheduleService;
import java.time.Instant;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1")
public class EventRoundScheduleController {
    private final EventRoundScheduleService schedule;
    private final AccountService accounts;

    public EventRoundScheduleController(EventRoundScheduleService schedule, AccountService accounts) {
        this.schedule = schedule;
        this.accounts = accounts;
    }

    @PutMapping("/events/{id}/round-schedule")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void update(@PathVariable long id, @RequestBody Map<Integer, Instant> times,
                       @RequestHeader(value = "Authorization", required = false) String authorization) {
        schedule.replace(id, accounts.requirePlayer(authorization).id(), times);
    }

    @PutMapping("/admin/events/{id}/round-schedule")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void updateAsAdmin(@PathVariable long id, @RequestBody Map<Integer, Instant> times,
                              @RequestHeader(value = "Authorization", required = false) String authorization) {
        schedule.replace(id, accounts.requireAdministrator(authorization).id(), times);
    }
}
