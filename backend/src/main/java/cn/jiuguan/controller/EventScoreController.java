package cn.jiuguan.controller;

import cn.jiuguan.dto.EventScoreReport;
import cn.jiuguan.dto.EventScoreboard;
import cn.jiuguan.dto.EventSeatReplacement;
import cn.jiuguan.service.EventScoreService;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** 赛事成绩接口。业务逻辑与事务边界都在 {@link EventScoreService}。 */
@RestController
@RequestMapping("/api/v1/events/{id}/scores")
public class EventScoreController {
    private final EventScoreService scores;

    public EventScoreController(EventScoreService scores) {
        this.scores = scores;
    }

    @GetMapping
    public EventScoreboard view(@PathVariable long id,
                                @RequestHeader(value = "Authorization", required = false) String authorization) {
        return scores.view(id, authorization);
    }

    @PostMapping("/desks/{desk}/seats/{seat}/replace")
    public EventSeatReplacement replaceAbsent(@PathVariable long id, @PathVariable long desk, @PathVariable long seat,
                                              @RequestHeader(value = "Authorization", required = false) String authorization) {
        return scores.replaceAbsent(id, desk, seat, authorization);
    }

    @PutMapping("/desks/{desk}/games/{number}/seats/{seat}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void report(@PathVariable long id, @PathVariable long desk, @PathVariable int number,
                       @PathVariable long seat, @RequestBody @Valid EventScoreReport input,
                       @RequestHeader(value = "Authorization", required = false) String authorization) {
        scores.report(id, desk, number, seat, input, authorization);
    }

    @DeleteMapping("/desks/{desk}/games/{number}/seats/{seat}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void clearRank(@PathVariable long id, @PathVariable long desk, @PathVariable int number,
                          @PathVariable long seat, @RequestParam int rank,
                          @RequestParam Long version,
                          @RequestHeader(value = "Authorization", required = false) String authorization) {
        scores.clearRank(id, desk, number, seat, rank, version, authorization);
    }

    @PostMapping("/desks/{desk}/games/{number}/confirm")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void confirm(@PathVariable long id, @PathVariable long desk, @PathVariable int number,
                        @RequestParam(value = "snapshot", required = false) String snapshot,
                        @RequestHeader(value = "Authorization", required = false) String authorization) {
        scores.confirm(id, desk, number, authorization, snapshot);
    }
}
