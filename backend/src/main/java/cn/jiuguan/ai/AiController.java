package cn.jiuguan.ai;

import cn.jiuguan.WebSurface;
import cn.jiuguan.service.AccountService;
import java.util.List;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1")
public class AiController {
    private final WebSurface surface;
    private final AccountService accounts;
    private final AiLedger ledger;
    private final AiService service;

    AiController(WebSurface surface, AccountService accounts, AiLedger ledger, AiService service) {
        this.surface=surface;
        this.accounts=accounts;
        this.ledger=ledger;
        this.service=service;
    }

    private long actor(String auth) {
        return (surface.admin()?accounts.requireAdministrator(auth):accounts.requirePlayer(auth)).id();
    }

    @GetMapping({"/ai/status","/admin/ai/status"})
    public AiLedger.Status status(@RequestHeader("Authorization") String auth) {
        return ledger.status(actor(auth));
    }

    @PostMapping({"/ai/generate","/admin/ai/generate"})
    public AiService.Draft generate(@RequestHeader("Authorization") String auth,@RequestBody AiService.Request req) {
        return service.manual(actor(auth),surface.admin(),req);
    }

    @GetMapping("/admin/ai/settings")
    public AiLedger.Settings settings(@RequestHeader("Authorization") String auth) {
        accounts.requireAdministrator(auth);
        return ledger.settings();
    }

    @PutMapping("/admin/ai/settings")
    public AiLedger.Settings save(@RequestHeader("Authorization") String auth,@RequestBody AiLedger.Change change) {
        return ledger.update(accounts.requireAdministrator(auth).id(),change);
    }

    @GetMapping("/admin/ai/logs")
    public List<AiLedger.Entry> logs(@RequestHeader("Authorization") String auth,
                                     @RequestParam(defaultValue="30") int limit) {
        accounts.requireAdministrator(auth);
        return ledger.logs(limit);
    }
}
