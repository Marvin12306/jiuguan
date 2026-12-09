package cn.jiuguan.controller;

import cn.jiuguan.dto.ModerationCaseView;
import cn.jiuguan.dto.ModerationOpened;
import cn.jiuguan.dto.ModerationSubmit;
import cn.jiuguan.dto.ModerationTransition;
import cn.jiuguan.service.ModerationService;
import jakarta.validation.Valid;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

/** 举报与成绩异议工单接口。只做参数绑定与委派，业务规则在 {@link ModerationService}。 */
@RestController
@RequestMapping("/api/v1")
public class ModerationController {
    private final ModerationService moderation;

    public ModerationController(ModerationService moderation) {
        this.moderation = moderation;
    }

    @PostMapping("/events/{id}/appeals")
    @ResponseStatus(HttpStatus.CREATED)
    public ModerationOpened appeal(@PathVariable long id,
                                   @RequestBody @Valid ModerationSubmit input,
                                   @RequestHeader(value = "Authorization", required = false) String auth) {
        return moderation.appeal(id, input, auth);
    }

    @PostMapping("/cars/{id}/reports")
    @ResponseStatus(HttpStatus.CREATED)
    public ModerationOpened reportCar(@PathVariable long id,
                                      @RequestBody @Valid ModerationSubmit input,
                                      @RequestHeader(value = "Authorization", required = false) String auth) {
        return moderation.reportCar(id, input, auth);
    }

    @GetMapping("/me/cases")
    public List<ModerationCaseView> mine(@RequestHeader(value = "Authorization", required = false) String auth) {
        return moderation.mine(auth);
    }

    @GetMapping("/admin/cases")
    public List<ModerationCaseView> queue(@RequestHeader(value = "Authorization", required = false) String auth,
                                          @RequestParam(defaultValue = "") String status,
                                          @RequestParam(defaultValue = "") String kind) {
        return moderation.queue(auth, status, kind);
    }

    @PutMapping("/admin/cases/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void transition(@PathVariable long id,
                           @RequestBody @Valid ModerationTransition input,
                           @RequestHeader(value = "Authorization", required = false) String auth) {
        moderation.transition(id, input, auth);
    }
}
