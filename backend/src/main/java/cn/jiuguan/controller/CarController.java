package cn.jiuguan.controller;

import cn.jiuguan.dto.CarCreate;
import cn.jiuguan.dto.CarDetail;
import cn.jiuguan.dto.CarHistoryView;
import cn.jiuguan.dto.CarInvitationView;
import cn.jiuguan.dto.CarInviteRequest;
import cn.jiuguan.dto.CarRankReport;
import cn.jiuguan.dto.CarRecruitmentRequest;
import cn.jiuguan.dto.CarRefreshVersion;
import cn.jiuguan.dto.CarRoundView;
import cn.jiuguan.dto.CarView;
import cn.jiuguan.service.CarService;
import jakarta.validation.Valid;
import java.util.List;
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

/** 车队接口。业务逻辑与事务边界都在 {@link CarService}。 */
@RestController
@RequestMapping("/api/v1/cars")
public class CarController {
    private final CarService cars;

    public CarController(CarService cars) {
        this.cars = cars;
    }

    @GetMapping
    public List<CarView> list() {
        return cars.list();
    }

    @GetMapping("/mine/locked")
    public List<CarView> myLockedCars(@RequestHeader(value = "Authorization", required = false) String authorization) {
        return cars.myLockedCars(authorization);
    }

    @GetMapping("/mine/active")
    public List<CarView> myActiveCars(@RequestHeader(value = "Authorization", required = false) String authorization) {
        return cars.myActiveCars(authorization);
    }

    @GetMapping("/mine/history")
    public List<CarView> historyCars(@RequestHeader(value = "Authorization", required = false) String auth,
                                     @RequestParam(required = false) Long before) {
        return cars.myHistory(auth, before);
    }

    @GetMapping("/{id}/refresh-version")
    public CarRefreshVersion refreshVersion(@PathVariable long id) {
        return cars.refreshVersion(id);
    }

    @GetMapping("/{id}")
    public CarDetail detail(@PathVariable long id,
                            @RequestHeader(value = "Authorization", required = false) String authorization) {
        return cars.detail(id, authorization);
    }

    @GetMapping("/{id}/history")
    public List<CarHistoryView> history(@PathVariable long id) {
        return cars.history(id);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public CarDetail create(@RequestBody @Valid CarCreate input,
                            @RequestHeader(value = "Authorization", required = false) String authorization) {
        return cars.create(input, authorization);
    }

    @PostMapping("/{id}/join")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void join(@PathVariable long id,
                     @RequestHeader(value = "Authorization", required = false) String authorization) {
        cars.join(id, authorization);
    }

    @PostMapping("/{id}/invitations")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void invite(@PathVariable long id, @RequestBody @Valid CarInviteRequest input,
                       @RequestHeader(value = "Authorization", required = false) String authorization) {
        cars.invite(id, input, authorization);
    }

    @GetMapping("/invitations/mine")
    public List<CarInvitationView> inbox(@RequestHeader(value = "Authorization", required = false) String authorization) {
        return cars.inbox(authorization);
    }

    @GetMapping("/{id}/invitations")
    public List<CarInvitationView> sent(@PathVariable long id,
                                        @RequestHeader(value = "Authorization", required = false) String authorization) {
        return cars.sent(id, authorization);
    }

    @PostMapping("/invitations/{inviteId}/{decision:accept|decline}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void respond(@PathVariable long inviteId, @PathVariable String decision,
                        @RequestHeader(value = "Authorization", required = false) String authorization) {
        cars.respond(inviteId, decision, authorization);
    }

    @PutMapping("/{id}/recruitment")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void recruitment(@PathVariable long id, @RequestBody @Valid CarRecruitmentRequest input,
                            @RequestHeader(value = "Authorization", required = false) String authorization) {
        cars.recruitment(id, input, authorization);
    }

    @DeleteMapping("/{id}/members/{playerId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void remove(@PathVariable long id, @PathVariable long playerId,
                       @RequestParam(required = false) Long membershipId,
                       @RequestParam(required=false) Long roundId, @RequestParam(required=false) String carVersion,
                       @RequestHeader(value = "Authorization", required = false) String authorization) {
        cars.remove(id, playerId, membershipId, roundId, carVersion, authorization);
    }

    @PutMapping("/{id}/rounds/{roundId}/players/{playerId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void report(@PathVariable long id, @PathVariable long roundId, @PathVariable long playerId,
                       @RequestBody @Valid CarRankReport input,
                       @RequestHeader(value = "Authorization", required = false) String authorization) {
        cars.report(id, roundId, playerId, input, authorization);
    }

    @DeleteMapping("/{id}/rounds/{roundId}/players/{playerId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void clearRank(@PathVariable long id, @PathVariable long roundId, @PathVariable long playerId,
                          @RequestParam int rank, @RequestParam long version,
                          @RequestHeader(value = "Authorization", required = false) String authorization) {
        cars.clearRank(id, roundId, playerId, rank, version, authorization);
    }

    @PostMapping("/{id}/rounds/{roundId}/confirm")
    public CarRoundView confirm(@PathVariable long id, @PathVariable long roundId,
                                @RequestParam(value = "snapshot", required = false) String snapshot,
                                @RequestHeader(value = "Authorization", required = false) String authorization) {
        return cars.confirm(id, roundId, authorization, snapshot);
    }

    @PostMapping("/{id}/rounds/{roundId}/next")
    public CarRoundView next(@PathVariable long id, @PathVariable long roundId,
                             @RequestHeader(value = "Authorization", required = false) String authorization) {
        return cars.next(id, roundId, authorization);
    }

    @PostMapping("/{id}/rounds/{roundId}/disband")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void disband(@PathVariable long id, @PathVariable long roundId,
                        @RequestParam(value = "snapshot", required = false) String snapshot,
                        @RequestHeader(value = "Authorization", required = false) String authorization) {
        cars.disband(id, roundId, authorization, snapshot);
    }
}
