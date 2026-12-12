package cn.jiuguan.controller;

import cn.jiuguan.service.AccountService;
import cn.jiuguan.service.PlayerAchievementService;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/admin/achievement-reference")
public class AdminAchievementReferenceController {
    public record Reference(String gameId) {}

    private final AccountService accounts;
    private final PlayerAchievementService achievements;

    public AdminAchievementReferenceController(AccountService accounts, PlayerAchievementService achievements) {
        this.accounts = accounts;
        this.achievements = achievements;
    }

    @GetMapping
    public Reference get(@RequestHeader(value = "Authorization", required = false) String authorization) {
        accounts.requireAdministrator(authorization);
        return new Reference(achievements.reference());
    }

    @PutMapping
    public Reference update(@RequestHeader(value = "Authorization", required = false) String authorization,
                            @RequestBody Reference input) {
        accounts.requireAdministrator(authorization);
        return new Reference(achievements.setReference(input.gameId()));
    }
}
