package cn.jiuguan.controller;

import cn.jiuguan.dto.EventRewardCreate;
import cn.jiuguan.dto.EventRewardPlan;
import cn.jiuguan.dto.EventRewardUpdate;
import cn.jiuguan.service.EventRewardService;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

/** 赛事奖励接口。只做参数绑定与委派。 */
@RestController
@RequestMapping("/api/v1/events/{id}/rewards")
public class EventRewardController {
    private final EventRewardService rewards;

    public EventRewardController(EventRewardService rewards) {
        this.rewards = rewards;
    }

    @GetMapping
    public EventRewardPlan view(@PathVariable long id,
                                @RequestHeader(value = "Authorization", required = false) String auth) {
        return rewards.view(id, auth);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void add(@PathVariable long id, @RequestBody @Valid EventRewardCreate body,
                    @RequestHeader(value = "Authorization", required = false) String auth) {
        rewards.add(id, body, auth);
    }

    @DeleteMapping("/{item}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void remove(@PathVariable long id, @PathVariable long item,
                       @RequestHeader(value = "Authorization", required = false) String auth) {
        rewards.remove(id, item, auth);
    }

    @PostMapping("/lock")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void lock(@PathVariable long id,
                     @RequestHeader(value = "Authorization", required = false) String auth) {
        rewards.lock(id, auth);
    }

    @PutMapping("/payouts/{payout}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void update(@PathVariable long id, @PathVariable long payout,
                       @RequestBody @Valid EventRewardUpdate body,
                       @RequestHeader(value = "Authorization", required = false) String auth) {
        rewards.update(id, payout, body, auth);
    }
}
