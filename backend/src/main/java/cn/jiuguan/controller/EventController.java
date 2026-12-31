package cn.jiuguan.controller;

import cn.jiuguan.dto.EventCancelRequest;
import cn.jiuguan.dto.EventCreate;
import cn.jiuguan.dto.EventDetail;
import cn.jiuguan.dto.EventEditRequest;
import cn.jiuguan.dto.EventInviteReply;
import cn.jiuguan.dto.EventJoin;
import cn.jiuguan.dto.EventRefundRequest;
import cn.jiuguan.dto.EventRefreshVersion;
import cn.jiuguan.dto.EventRegistrationResult;
import cn.jiuguan.dto.EventReserveInvitation;
import cn.jiuguan.dto.EventReserveCandidate;
import cn.jiuguan.dto.EventReserveAdd;
import cn.jiuguan.dto.EventReserveInviteRequest;
import cn.jiuguan.dto.EventSponsor;
import cn.jiuguan.dto.EventSponsorRequest;
import cn.jiuguan.dto.EventView;
import cn.jiuguan.service.EventService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import java.time.Instant;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** 赛事接口。业务逻辑与事务边界都在 {@link EventService}。 */
@RestController
@RequestMapping("/api/v1/events")
public class EventController {
    private final EventService events;

    public EventController(EventService events) {
        this.events = events;
    }

    @GetMapping
    public List<EventView> list() {
        return events.list();
    }

    @GetMapping("/mine/history")
    public List<EventView> myEvents(
            @RequestHeader(value = "Authorization", required = false) String auth,
            @org.springframework.web.bind.annotation.RequestParam(required = false) Long before) {
        return events.myEvents(auth, before);
    }

    @GetMapping("/mine/registrations")
    public java.util.Map<String,String> myRegistrations(
            @RequestHeader(value = "Authorization", required = false) String authorization) {
        return events.myRegistrations(authorization);
    }

    @GetMapping("/{id}/refresh-version")
    public EventRefreshVersion refreshVersion(@PathVariable long id) {
        return events.refreshVersion(id);
    }

    @GetMapping("/{id}")
    public EventDetail detail(@PathVariable long id,
                              @RequestHeader(value = "Authorization", required = false) String authorization) {
        return events.detail(id, authorization);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public EventDetail create(@RequestBody @Valid EventCreate input,
                              @RequestHeader(value = "Authorization", required = false) String authorization) {
        return events.create(input, authorization);
    }

    @PutMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void editOwnEvent(@PathVariable long id, @RequestBody @Valid EventEditRequest input,
                             @RequestHeader(value = "Authorization", required = false) String authorization) {
        events.editOwnEvent(id, input, authorization);
    }

    @GetMapping("/{id}/reserve-candidates")
    public List<EventReserveCandidate> reserveCandidates(@PathVariable long id, @RequestParam("q") String query,
            @RequestHeader(value = "Authorization", required = false) String authorization) {
        return events.reserveCandidates(id, query, authorization);
    }

    @PostMapping("/{id}/reserves")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void addReserve(@PathVariable long id, @RequestBody @Valid EventReserveAdd input,
            @RequestHeader(value = "Authorization", required = false) String authorization) {
        events.addReserve(id, input, authorization);
    }

    @PostMapping("/{id}/reserve-invitations")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void inviteReserve(@PathVariable long id, @RequestBody @Valid EventReserveInviteRequest input,
                              @RequestHeader(value = "Authorization", required = false) String authorization) {
        events.inviteReserveOwn(id, input, authorization);
    }

    @GetMapping("/reserve-invitations/mine")
    public List<EventReserveInvitation> reserveInvitations(
            @RequestHeader(value = "Authorization", required = false) String authorization) {
        return events.reserveInvitations(authorization);
    }

    @PutMapping("/{id}/reserve-invitations/mine")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void replyReserve(@PathVariable long id, @RequestBody @Valid EventInviteReply reply,
                             @RequestHeader(value = "Authorization", required = false) String authorization) {
        events.replyReserve(id, reply, authorization);
    }

    @PostMapping("/{id}/registration")
    public EventRegistrationResult join(@PathVariable long id,
                                        @RequestBody(required = false) @Valid EventJoin input,
                                        @RequestHeader(value = "Authorization", required = false) String authorization) {
        return events.join(id, input, authorization);
    }

    @PostMapping("/{id}/reserve-registration")
    public EventRegistrationResult joinReserve(@PathVariable long id,
            @RequestHeader(value = "Authorization", required = false) String authorization) {
        return events.joinReserve(id, authorization);
    }

    @PostMapping("/{id}/confirm-reduction")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void confirmReduction(@PathVariable long id, @RequestParam("snapshot") String snapshot,
            @RequestHeader(value = "Authorization", required = false) String authorization) {
        events.confirmReduction(id, snapshot, authorization);
    }

    public record Extension(@NotNull Instant signupClosesAt, @NotBlank String expectedVersion) {}

    @PostMapping("/{id}/extend-signup")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void extendSignup(@PathVariable long id, @RequestBody @Valid Extension request,
            @RequestHeader(value = "Authorization", required = false) String authorization) {
        events.extendSignup(id, request.signupClosesAt(), request.expectedVersion(), authorization);
    }

    @DeleteMapping("/{id}/registration")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void withdraw(@PathVariable long id,
                         @RequestParam(value = "snapshot", required = false) String snapshot,
                         @RequestHeader(value = "Authorization", required = false) String authorization) {
        events.withdraw(id, authorization, snapshot);
    }

    @GetMapping("/{id}/sponsors")
    public List<EventSponsor> sponsors(@PathVariable long id,
                                       @RequestHeader(value = "Authorization", required = false) String authorization) {
        return events.sponsors(id, authorization);
    }

    @PostMapping("/{id}/sponsors")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void sponsor(@PathVariable long id, @RequestBody @Valid EventSponsorRequest input,
                        @RequestHeader(value = "Authorization", required = false) String authorization) {
        events.sponsor(id, input, authorization);
    }

    @PostMapping("/{id}/sponsors/{sponsorId}/confirm")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void confirmSponsor(@PathVariable long id, @PathVariable long sponsorId,
                               @RequestHeader(value = "Authorization", required = false) String authorization) {
        events.confirmSponsor(id, sponsorId, authorization);
    }

    @PostMapping("/{id}/sponsors/{sponsorId}/refund")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void refund(@PathVariable long id, @PathVariable long sponsorId,
                       @RequestBody @Valid EventRefundRequest input,
                       @RequestHeader(value = "Authorization", required = false) String authorization) {
        events.refund(id, sponsorId, input, authorization);
    }

    @PostMapping("/{id}/cancel")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void cancel(@PathVariable long id, @RequestBody @Valid EventCancelRequest input,
                       @RequestHeader(value = "Authorization", required = false) String authorization) {
        events.cancel(id, input, authorization);
    }
}
