package cn.jiuguan.controller;

import cn.jiuguan.dto.EventTemplate;
import cn.jiuguan.dto.EventTemplateCreate;
import cn.jiuguan.service.EventTemplateService;
import jakarta.validation.Valid;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

/** 赛制模板接口。只做参数绑定与委派。 */
@RestController
@RequestMapping("/api/v1/event-rule-templates")
public class EventTemplateController {
    private final EventTemplateService templates;

    public EventTemplateController(EventTemplateService templates) {
        this.templates = templates;
    }

    @GetMapping
    public List<EventTemplate> list(@RequestHeader(value = "Authorization", required = false) String auth) {
        return templates.list(auth);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public EventTemplate create(@RequestBody @Valid EventTemplateCreate input,
                                @RequestHeader(value = "Authorization", required = false) String auth) {
        return templates.create(input, auth);
    }
}
