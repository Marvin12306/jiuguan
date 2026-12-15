package cn.jiuguan.controller;

import cn.jiuguan.dto.EventSponsorRequest;
import cn.jiuguan.mapper.CommunityPrizePoolMapper.Sources;
import cn.jiuguan.service.CommunityPrizePoolService;
import cn.jiuguan.service.CommunityPrizePoolService.AllocationRequest;
import cn.jiuguan.service.CommunityPrizePoolService.Overview;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1")
public class CommunityPrizePoolController {
    private final CommunityPrizePoolService pool;

    public CommunityPrizePoolController(CommunityPrizePoolService pool) {
        this.pool = pool;
    }

    @GetMapping("/prize-pool")
    public Overview overview(@RequestParam(defaultValue = "1") int page,
                             @RequestParam(defaultValue = "") String kind,
                             @RequestHeader(value = "Authorization", required = false) String auth) {
        return pool.overview(auth, false, page, kind);
    }

    @PostMapping("/prize-pool/sponsors")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void register(@RequestBody @Valid EventSponsorRequest input,
                         @RequestHeader(value = "Authorization", required = false) String auth) {
        pool.register(input, auth);
    }

    @GetMapping("/events/{id}/prize-sources")
    public Sources sources(@PathVariable long id) {
        return pool.eventSources(id);
    }

    @GetMapping("/admin/prize-pool")
    public Overview adminOverview(@RequestParam(defaultValue = "1") int page,
                                  @RequestHeader(value = "Authorization", required = false) String auth) {
        return pool.overview(auth, true, page, "");
    }

    @PostMapping("/admin/prize-pool/sponsors/{id}/confirm")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void confirm(@PathVariable long id, @RequestHeader(value = "Authorization", required = false) String auth) {
        pool.confirm(id, auth);
    }

    @PostMapping("/admin/prize-pool/sponsors/{id}/allocations")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void allocate(@PathVariable long id, @RequestBody @Valid AllocationRequest input,
                         @RequestHeader(value = "Authorization", required = false) String auth) {
        pool.allocate(id, input, auth);
    }

    @PostMapping("/admin/prize-pool/requests/{id}/approve")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void approveRequest(@PathVariable long id,
                               @RequestHeader(value = "Authorization", required = false) String auth) {
        pool.resolveRequest(id, true, auth);
    }

    @PostMapping("/admin/prize-pool/requests/{id}/reject")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void rejectRequest(@PathVariable long id,
                              @RequestHeader(value = "Authorization", required = false) String auth) {
        pool.resolveRequest(id, false, auth);
    }
}
