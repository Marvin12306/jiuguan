package cn.jiuguan.controller;

import cn.jiuguan.dto.AccountGameId;
import cn.jiuguan.dto.AccountLogin;
import cn.jiuguan.dto.AccountPasswordChange;
import cn.jiuguan.dto.AccountProfile;
import cn.jiuguan.dto.AccountRegister;
import cn.jiuguan.dto.AccountSession;
import cn.jiuguan.dto.AccountWebLoginStatus;
import cn.jiuguan.dto.AccountWebPassword;
import cn.jiuguan.service.AccountService;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

/** 账号接口：注册、登录、登出、自己的档案与密码。只做参数绑定与委派。 */
@RestController
@RequestMapping("/api/v1")
public class AccountController {
    private final AccountService accounts;

    public AccountController(AccountService accounts) {
        this.accounts = accounts;
    }

    @PostMapping("/auth/register")
    @ResponseStatus(HttpStatus.CREATED)
    public AccountProfile register(@RequestBody @Valid AccountRegister input) {
        return accounts.register(input);
    }

    @PostMapping("/auth/login")
    public AccountSession login(@RequestBody @Valid AccountLogin input) {
        return accounts.login(input);
    }

    @PostMapping("/auth/logout")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void logout(@RequestHeader(value = "Authorization", required = false) String authorization) {
        accounts.logout(authorization);
    }

    @GetMapping("/me")
    public AccountProfile me(@RequestHeader(value = "Authorization", required = false) String authorization) {
        return accounts.me(authorization);
    }

    @PutMapping("/me/game-id")
    public AccountProfile gameId(@RequestHeader(value = "Authorization", required = false) String authorization,
                                 @RequestBody @Valid AccountGameId input) {
        return accounts.updateGameId(authorization, input);
    }

    @GetMapping("/me/web-login")
    public AccountWebLoginStatus webLoginStatus(
            @RequestHeader(value = "Authorization", required = false) String authorization) {
        return accounts.webLoginStatus(authorization);
    }

    @PostMapping("/me/web-login")
    public AccountWebLoginStatus enableWebLogin(
            @RequestHeader(value = "Authorization", required = false) String authorization,
            @Valid @RequestBody AccountWebPassword input) {
        return accounts.enableWebLogin(authorization, input);
    }

    @PutMapping("/admin/me/password")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void changeAdminPassword(@RequestBody @Valid AccountPasswordChange input,
                                    @RequestHeader(value = "Authorization", required = false) String authorization) {
        accounts.changeOwnPassword(authorization, input, true);
    }

    @PutMapping("/me/password")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void changePlayerPassword(@RequestBody @Valid AccountPasswordChange input,
                                     @RequestHeader(value = "Authorization", required = false) String authorization) {
        accounts.changeOwnPassword(authorization, input, false);
    }
}
