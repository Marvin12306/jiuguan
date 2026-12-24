package cn.jiuguan.achievement;

import cn.jiuguan.common.Problems;
import cn.jiuguan.service.AccountService;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1")
public class CrownController {
    private final AccountService accounts;
    private final CrownViews views;
    private final JdbcTemplate db;

    public CrownController(AccountService accounts,CrownViews views,JdbcTemplate db) {
        this.accounts=accounts;
        this.views=views;
        this.db=db;
    }

    @GetMapping("/me/crown")
    public Map<String,Object> hall(@RequestHeader("Authorization") String auth,
            @RequestParam(defaultValue="0") long season,@RequestParam(defaultValue="1") int page) {
        return views.hall(accounts.requirePlayer(auth).id(),season,page);
    }

    @PutMapping("/me/crown/display")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void wear(@RequestHeader("Authorization") String auth,@RequestBody CrownViews.Wear form) {
        views.wear(accounts.requirePlayer(auth).id(),form);
    }

    @GetMapping("/admin/crown")
    public List<Map<String,Object>> enabled(@RequestHeader("Authorization") String auth) {
        accounts.requireAdministrator(auth);
        return views.seasons();
    }

    @PostMapping("/admin/crown/{season}")
    @Transactional
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void activate(@RequestHeader("Authorization") String auth,@PathVariable long season) {
        long actor=accounts.requireAdministrator(auth).id();
        var current=db.queryForObject("SELECT active_season_id FROM community_season_clock WHERE id=1 FOR UPDATE",Long.class);
        if(!Objects.equals(current,season)) throw Problems.of(HttpStatus.CONFLICT,"请先核对当前赛季");
        if(!db.queryForList("SELECT season_id FROM crown_season WHERE season_id=?",Long.class,season).isEmpty()) return;
        db.update("INSERT INTO crown_season(season_id) VALUES(?)",season);
        db.update("INSERT INTO audit_events(actor_id,action,object_type,object_key,reason) VALUES(?,'crown.enabled','season',?,'启用王冠争夺战，不补历史对局')",actor,""+season);
    }
}
