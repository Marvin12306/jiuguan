package cn.jiuguan.controller;

import cn.jiuguan.service.AccountService;
import cn.jiuguan.service.CommunitySeasonService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1")
public class CommunitySeasonController {
    public record SwitchSeason(@NotBlank @Size(max = 80) String name,
                               @NotBlank @Pattern(regexp = "0|[1-9][0-9]{0,18}") String expectedSeasonId) {}

    private final AccountService accounts;
    private final CommunitySeasonService seasons;

    public CommunitySeasonController(AccountService accounts, CommunitySeasonService seasons) {
        this.accounts = accounts;
        this.seasons = seasons;
    }

    @GetMapping("/seasons")
    public List<CommunitySeasonService.Season> list() {
        return seasons.list();
    }

    @GetMapping("/admin/seasons")
    public List<CommunitySeasonService.Season> adminList(@RequestHeader(value = "Authorization", required = false) String auth) {
        accounts.requireAdministrator(auth);
        return seasons.list();
    }

    @PostMapping("/admin/seasons")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void switchSeason(@Valid @RequestBody SwitchSeason input,
                             @RequestHeader(value = "Authorization", required = false) String auth) {
        seasons.switchSeason(input.name(), input.expectedSeasonId(), accounts.requireAdministrator(auth).id());
    }
}
