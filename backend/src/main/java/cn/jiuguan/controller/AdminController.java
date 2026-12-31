package cn.jiuguan.controller;

import cn.jiuguan.dto.AdminAuditPage;
import cn.jiuguan.dto.AdminCarRecord;
import cn.jiuguan.dto.AdminDirectory;
import cn.jiuguan.dto.AdminEventRecord;
import cn.jiuguan.dto.AdminOverview;
import cn.jiuguan.dto.AdminPermissions;
import cn.jiuguan.dto.AdminPlayerRecord;
import cn.jiuguan.dto.AdminReason;
import cn.jiuguan.dto.AdminResetPassword;
import cn.jiuguan.dto.AdminStatusChange;
import cn.jiuguan.dto.EventEditRequest;
import cn.jiuguan.dto.EventReserveInviteRequest;
import cn.jiuguan.dto.EventReserveCandidate;
import cn.jiuguan.dto.EventReserveAdd;
import java.util.List;
import cn.jiuguan.dto.EventScoreReport;
import cn.jiuguan.dto.EventSeatReplacement;
import cn.jiuguan.service.AdminService;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

/** 运营后台接口。只做参数绑定与委派，业务规则在 {@link AdminService}。 */
@RestController
@RequestMapping("/api/v1/admin")
public class AdminController {
    private final AdminService admin;

    public AdminController(AdminService admin) {
        this.admin = admin;
    }

    @GetMapping("/overview")
    public AdminOverview overview(@RequestHeader(value = "Authorization", required = false) String auth) {
        return admin.overview(auth);
    }

    @GetMapping("/cars/{id}")
    public AdminCarRecord car(@PathVariable long id,
                              @RequestHeader(value = "Authorization", required = false) String auth) {
        return admin.car(id, auth);
    }

    @GetMapping("/events/{id}")
    public AdminEventRecord event(@PathVariable long id,
                                  @RequestHeader(value = "Authorization", required = false) String auth) {
        return admin.event(id, auth);
    }

    @PutMapping("/events/{id}/scores/desks/{desk}/games/{number}/seats/{seat}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void reportEventRank(@PathVariable long id, @PathVariable long desk, @PathVariable int number,
                                @PathVariable long seat, @RequestBody @Valid EventScoreReport input,
                                @RequestHeader(value = "Authorization", required = false) String auth) {
        admin.reportEventRank(id, desk, number, seat, input, auth);
    }

    @DeleteMapping("/events/{id}/scores/desks/{desk}/games/{number}/seats/{seat}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void clearEventRank(@PathVariable long id, @PathVariable long desk, @PathVariable int number,
                               @PathVariable long seat, @RequestParam int rank, @RequestParam Long version,
                               @RequestHeader(value = "Authorization", required = false) String auth) {
        admin.clearEventRank(id, desk, number, seat, rank, version, auth);
    }

    @PostMapping("/events/{id}/scores/desks/{desk}/games/{number}/confirm")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void confirmEventGame(@PathVariable long id, @PathVariable long desk, @PathVariable int number,
                                 @RequestParam(value = "snapshot", required = false) String snapshot,
                                 @RequestHeader(value = "Authorization", required = false) String auth) {
        admin.confirmEventGame(id, desk, number, auth, snapshot);
    }

    @PostMapping("/events/{id}/scores/desks/{desk}/seats/{seat}/replace")
    public EventSeatReplacement replaceEventSeat(@PathVariable long id, @PathVariable long desk,
                                                 @PathVariable long seat,
                                                 @RequestHeader(value = "Authorization", required = false) String auth) {
        return admin.replaceEventSeat(id, desk, seat, auth);
    }

    @GetMapping("/players/{id}")
    public AdminPlayerRecord player(@PathVariable long id,
                                    @RequestHeader(value = "Authorization", required = false) String auth) {
        return admin.player(id, auth);
    }

    @PutMapping("/players/{id}/status")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void setPlayerStatus(@PathVariable long id, @RequestBody @Valid AdminStatusChange input,
                                @RequestHeader(value = "Authorization", required = false) String auth) {
        admin.setPlayerStatus(id, input, auth);
    }

    @PutMapping("/players/{id}/permissions")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void setPermissions(@PathVariable long id, @RequestBody @Valid AdminPermissions input,
                               @RequestHeader(value = "Authorization", required = false) String auth) {
        admin.setPermissions(id, input, auth);
    }

    @PutMapping("/players/{id}/password")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void resetPassword(@PathVariable long id, @RequestBody @Valid AdminResetPassword input,
                              @RequestHeader(value = "Authorization", required = false) String auth) {
        admin.resetPassword(id, input, auth);
    }

    @PostMapping("/cars/{id}/cancel")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void cancelCar(@PathVariable long id, @RequestBody @Valid AdminReason input,
                          @RequestHeader(value = "Authorization", required = false) String auth) {
        admin.cancelCar(id, input, auth);
    }

    @PostMapping("/events/{id}/cancel")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void cancelEvent(@PathVariable long id, @RequestBody @Valid AdminReason input,
                            @RequestHeader(value = "Authorization", required = false) String auth) {
        admin.cancelEvent(id, input, auth);
    }

    @PutMapping("/events/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void editEvent(@PathVariable long id, @Valid @RequestBody EventEditRequest input,
                          @RequestHeader(value = "Authorization", required = false) String auth) {
        admin.editEvent(id, input, auth);
    }

    @PostMapping("/events/{id}/confirm-reduction")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void confirmReduction(@PathVariable long id, @RequestParam("snapshot") String snapshot,
                                @RequestHeader(value = "Authorization", required = false) String auth) {
        admin.confirmReduction(id, snapshot, auth);
    }

    @GetMapping("/events/{id}/reserve-candidates")
    public List<EventReserveCandidate> reserveCandidates(@PathVariable long id, @RequestParam("q") String query,
            @RequestHeader(value = "Authorization", required = false) String auth) {
        return admin.reserveCandidates(id, query, auth);
    }

    @PostMapping("/events/{id}/reserves")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void addReserve(@PathVariable long id, @Valid @RequestBody EventReserveAdd input,
                           @RequestHeader(value = "Authorization", required = false) String auth) {
        admin.addReserve(id, input, auth);
    }

    @PostMapping("/events/{id}/reserve-invitations")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void inviteReserve(@PathVariable long id, @Valid @RequestBody EventReserveInviteRequest input,
                              @RequestHeader(value = "Authorization", required = false) String auth) {
        admin.inviteReserve(id, input, auth);
    }

    @GetMapping("/audit")
    public AdminAuditPage audit(@RequestParam(defaultValue = "") String kind,
                                @RequestParam(defaultValue = "") String action,
                                @RequestParam(defaultValue = "") String q,
                                @RequestParam(defaultValue = "") String target,
                                @RequestParam(defaultValue = "1") int page,
                                @RequestParam(defaultValue = "20") int limit,
                                @RequestHeader(value = "Authorization", required = false) String auth) {
        return admin.audit(kind, action, q, target, page, limit, auth);
    }

    @GetMapping("/directory/{resource}")
    public AdminDirectory directory(@PathVariable String resource,
                                    @RequestParam(defaultValue = "") String q,
                                    @RequestParam(defaultValue = "1") int page,
                                    @RequestParam(defaultValue = "") String status,
                                    @RequestParam(defaultValue = "") String login,
                                    @RequestHeader(value = "Authorization", required = false) String auth) {
        return admin.directory(resource, q, page, status, login, auth);
    }
}
