package cn.jiuguan.controller;

import cn.jiuguan.service.AccountService;
import cn.jiuguan.service.EventSeatingService;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1")
public class EventSeatingController {
    private final EventSeatingService seating;
    private final AccountService accounts;

    public EventSeatingController(EventSeatingService seating, AccountService accounts) {
        this.seating = seating;
        this.accounts = accounts;
    }

    @PutMapping("/events/{id}/rounds/{round}/table/{table}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void choose(@PathVariable long id, @PathVariable int round, @PathVariable int table,
                       @RequestHeader(value = "Authorization", required = false) String auth) {
        seating.choose(id, round, table, auth);
    }

    @PostMapping("/events/{id}/rounds/{round}/fill-seats")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void fill(@PathVariable long id, @PathVariable int round,
                     @RequestHeader(value = "Authorization", required = false) String auth) {
        seating.fill(id, round, accounts.requireGameId(auth).id());
    }

    @PostMapping("/admin/events/{id}/rounds/{round}/fill-seats")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void fillAsAdmin(@PathVariable long id, @PathVariable int round,
                            @RequestHeader(value = "Authorization", required = false) String auth) {
        seating.fill(id, round, accounts.requireAdministrator(auth).id());
    }
}
