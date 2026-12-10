package cn.jiuguan;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.Locale;
import org.springframework.http.HttpStatus;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1")
public class Accounts {
    private final JdbcClient db;
    private final WebSurface surface;
    private final SecureRandom random = new SecureRandom();
    private final BCryptPasswordEncoder passwords = new BCryptPasswordEncoder();
    private final String dummyHash = passwords.encode("unused-password");

    Accounts(JdbcClient db, WebSurface surface) {
        this.db = db;
        this.surface = surface;
    }

    record Register(@Pattern(regexp = "[a-zA-Z0-9_]{4,40}") @NotNull String username,
                    String gameId,
                    @NotNull @Size(min = 10, max = 72) String password) {}
    record Login(@NotBlank @Size(max=100) String username,
                 @NotNull @Size(min = 10, max = 72) String password) {}
    record GameId(String gameId) {}
    record WebLoginStatus(boolean enabled) {}
    record WebPassword(@NotNull @Size(min=10,max=72) String password) {}
    public record Player(long id, String displayName, String gameId, boolean platformAdmin) {}
    record Profile(String id, String displayName, String gameId, boolean platformAdmin) {}
    record Session(String token, long expiresInSeconds) {}
    private record Credential(long id, String hash, String status, boolean administrator) {}

    @PostMapping("/auth/register")
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    Profile register(@RequestBody @Valid Register input) {
        validatePassword(input.password());
        String gameId = validateGameId(input.gameId());
        long id;
        try {
            id = Ids.insert(db.sql("INSERT INTO app_users(display_name,game_id) VALUES (?,?)").params(gameId,gameId));
        } catch (DuplicateKeyException conflict) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,"该战网 ID 已注册。若使用微信注册，请在小程序内开通网页登录");
        }
        db.sql("INSERT INTO auth_identities(user_id,provider,provider_scope,provider_subject) VALUES (?,'web','local',?)")
            .params(id, input.username().toLowerCase(Locale.ROOT)).update();
        db.sql("INSERT INTO web_credentials(user_id,password_hash) VALUES (?,?)")
            .params(id, passwords.encode(input.password())).update();
        return new Profile(Long.toString(id), gameId, gameId, false);
    }

    @PostMapping("/auth/login")
    @Transactional
    Session login(@RequestBody @Valid Login input) {
        validatePassword(input.password());
        String identifier=input.username().strip();
        boolean byGameId=identifier.contains("#");
        String lookup=byGameId?"u.active_game_id=?":"EXISTS (SELECT 1 FROM auth_identities i WHERE i.user_id=u.id "
            +"AND i.provider='web' AND i.provider_scope='local' AND i.provider_subject=?)";
        var credential = db.sql("""
            SELECT u.id,c.password_hash,u.status,u.is_platform_admin FROM app_users u
            JOIN web_credentials c ON c.user_id=u.id WHERE %s FOR UPDATE
            """.formatted(lookup)).param(identifier.toLowerCase(Locale.ROOT))
            .query((rs, row) -> new Credential(rs.getLong(1), rs.getString(2), rs.getString(3), rs.getBoolean(4))).optional();
        if (!passwords.matches(input.password(), credential.map(Credential::hash).orElse(dummyHash))
            || credential.isEmpty() || !credential.get().status().equals("active")) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "账号或密码错误");
        }
        if (surface.admin() && !credential.get().administrator())
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "仅平台管理员可登录");
        return issueSession(credential.get().id());
    }

    private Session issueSession(long id) {
        byte[] bytes = new byte[32];
        random.nextBytes(bytes);
        String token = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        db.sql("INSERT INTO user_sessions(token_hash,user_id,surface,expires_at) VALUES (?,?,?,UTC_TIMESTAMP(6)+INTERVAL 12 HOUR)")
            .params(hash(token), id, surface.name()).update();
        return new Session(token, 43200);
    }

    record WechatSession(String token, boolean needsGameId, boolean needsPassword) {}

    @Transactional
    WechatSession wechatLogin(String appId,String openId,String gameId,String password) {
        var account=db.sql("""
            SELECT u.id,u.status FROM auth_identities i JOIN app_users u ON u.id=i.user_id
            WHERE i.provider='wechat_mini' AND i.provider_scope=? AND i.provider_subject=? FOR UPDATE
            """).params(appId,openId).query((rs,row)->new WechatAccount(rs.getLong(1),rs.getString(2))).optional();
        if(account.isPresent()) {
            if(!account.get().status().equals("active"))
                throw new ResponseStatusException(HttpStatus.FORBIDDEN,"该账号当前不可登录");
            return new WechatSession(issueSession(account.get().id()).token(),false,false);
        }
        if(gameId==null) return new WechatSession(null,true,false);
        String tag=validateGameId(gameId);
        var existing=db.sql("""
            SELECT u.id,u.status,c.password_hash,
              EXISTS(SELECT 1 FROM auth_identities i
                     WHERE i.user_id=u.id AND i.provider='wechat_mini' AND i.provider_scope=?)
            FROM app_users u LEFT JOIN web_credentials c ON c.user_id=u.id
            WHERE u.active_game_id=? FOR UPDATE
            """).params(appId,tag.toLowerCase(Locale.ROOT)).query((rs,row)->new WechatTarget(
                rs.getLong(1),rs.getString(2),rs.getString(3),rs.getBoolean(4))).optional();
        if(existing.isPresent()) {
            var target=existing.get();
            if(!target.status().equals("active")) throw new ResponseStatusException(HttpStatus.FORBIDDEN,"该账号当前不可登录");
            if(target.linked()) throw new ResponseStatusException(HttpStatus.CONFLICT,"该战网 ID 已绑定其他微信");
            if(target.passwordHash()==null) throw new ResponseStatusException(HttpStatus.CONFLICT,"该账号无法通过密码绑定，请联系管理员");
            if(password==null) return new WechatSession(null,false,true);
            validatePassword(password);
            if(!passwords.matches(password,target.passwordHash()))
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"原账号密码不正确");
            linkWechat(target.id(),appId,openId);
            return new WechatSession(issueSession(target.id()).token(),false,false);
        }
        if(password!=null) throw new ResponseStatusException(HttpStatus.CONFLICT,"账号状态已变化，请重新选择战网 ID");
        long id=Ids.insert(db.sql("INSERT INTO app_users(display_name,game_id) VALUES (?,?)").params(tag,tag));
        linkWechat(id,appId,openId);
        return new WechatSession(issueSession(id).token(),false,false);
    }

    private record WechatAccount(long id,String status) {}
    private record WechatTarget(long id,String status,String passwordHash,boolean linked) {}

    @Transactional
    void bindWechat(String auth,String appId,String openId) {
        long id=requireGameId(auth).id();
        db.sql("SELECT id FROM app_users WHERE id=? FOR UPDATE").param(id).query(Long.class).single();
        requireGameId(auth);
        boolean alreadyLinked=db.sql("""
            SELECT EXISTS(SELECT 1 FROM auth_identities
              WHERE provider='wechat_mini' AND provider_scope=? AND user_id=? AND provider_subject=?)
            """).params(appId,id,openId).query(Boolean.class).single();
        if(!alreadyLinked) linkWechat(id,appId,openId);
    }

    private void linkWechat(long id,String appId,String openId) {
        db.sql("""
            INSERT INTO auth_identities(user_id,provider,provider_scope,provider_subject) VALUES (?,'wechat_mini',?,?)
            """).params(id,appId,openId).update();
    }

    @PostMapping("/auth/logout")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void logout(@RequestHeader(value="Authorization", required=false) String authorization) {
        db.sql("DELETE FROM user_sessions WHERE token_hash=? AND surface=?").params(tokenHash(authorization),surface.name()).update();
    }

    @GetMapping("/me")
    Profile me(@RequestHeader(value="Authorization", required=false) String authorization) {
        return profile(surface.admin()?requireAdministrator(authorization):requirePlayer(authorization));
    }

    @PutMapping("/me/game-id")
    Profile gameId(@RequestHeader(value="Authorization", required=false) String authorization,
                   @RequestBody @Valid GameId input) {
        Player player = requirePlayer(authorization);
        String gameId = validateGameId(input.gameId());
        try {
            db.sql("UPDATE app_users SET game_id=?,display_name=? WHERE id=?").params(gameId,gameId,player.id()).update();
        } catch (DuplicateKeyException conflict) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,"该战网 ID 已被登记注册");
        }
        return new Profile(Long.toString(player.id()), gameId, gameId, player.platformAdmin());
    }

    @GetMapping("/me/web-login")
    WebLoginStatus webLoginStatus(@RequestHeader(value="Authorization",required=false) String auth) {
        return new WebLoginStatus(hasWebPassword(requirePlayer(auth).id()));
    }

    @PostMapping("/me/web-login")
    @Transactional
    WebLoginStatus enableWebLogin(@RequestHeader(value="Authorization",required=false) String auth,
                                  @Valid @RequestBody WebPassword input) {
        var player=requireGameId(auth);
        boolean eligible=db.sql("""
            SELECT u.status='active' AND u.game_id IS NOT NULL AND EXISTS (
                SELECT 1 FROM auth_identities i WHERE i.user_id=u.id AND i.provider='wechat_mini'
            ) FROM app_users u WHERE u.id=? FOR UPDATE
            """).param(player.id()).query(Boolean.class).single();
        if (!eligible) throw new ResponseStatusException(HttpStatus.FORBIDDEN,"请使用已绑定微信的账号开通网页登录");
        if (hasWebPassword(player.id()))
            throw new ResponseStatusException(HttpStatus.CONFLICT,"此账号已设有网页密码");
        validatePassword(input.password());
        db.sql("INSERT INTO web_credentials(user_id,password_hash) VALUES (?,?)")
            .params(player.id(),passwords.encode(input.password())).update();
        return new WebLoginStatus(true);
    }

    private boolean hasWebPassword(long player) {
        return db.sql("SELECT EXISTS(SELECT 1 FROM web_credentials WHERE user_id=?)")
            .param(player).query(Boolean.class).single();
    }

    record PasswordChange(@NotNull @Size(min=10,max=72) String currentPassword,
                          @NotNull @Size(min=10,max=72) String newPassword) {}

    @PutMapping("/admin/me/password")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    void changePassword(@RequestBody @Valid PasswordChange input,
                        @RequestHeader(value="Authorization",required=false) String auth) {
        changeOwnPassword(auth,input,true);
    }

    @PutMapping("/me/password")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    void changePlayerPassword(@RequestBody @Valid PasswordChange input,
                              @RequestHeader(value="Authorization",required=false) String auth) {
        changeOwnPassword(auth,input,false);
    }

    private void changeOwnPassword(String auth,PasswordChange input,boolean administrator) {
        var actor=administrator?requireAdministrator(auth):requirePlayer(auth);
        if (!administrator&&actor.platformAdmin())
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,"请在管理后台修改管理员密码");
        validatePassword(input.currentPassword());
        validatePassword(input.newPassword());
        var hash=db.sql("SELECT password_hash FROM web_credentials WHERE user_id=? FOR UPDATE")
            .param(actor.id()).query(String.class).optional()
            .orElseThrow(()->new ResponseStatusException(HttpStatus.CONFLICT,"当前账号未设置网页密码"));
        if (administrator) requireAdministrator(auth);
        else requirePlayer(auth);
        if (!passwords.matches(input.currentPassword(),hash))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"当前密码不正确");
        if (passwords.matches(input.newPassword(),hash))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"新密码需要与当前密码不同");
        replacePassword(actor.id(),input.newPassword());
        db.sql("""
            INSERT INTO audit_events(actor_id,action,object_type,object_key)
            VALUES (?,?,'player',?)
            """).params(actor.id(),administrator?"admin.password_changed":"player.password_changed",Long.toString(actor.id())).update();
    }

    public void replacePassword(long id,String password) {
        validatePassword(password);
        int updated=db.sql("UPDATE web_credentials SET password_hash=? WHERE user_id=?")
            .params(passwords.encode(password),id).update();
        if(updated==0) throw new ResponseStatusException(HttpStatus.CONFLICT,"当前账号未设置网页密码");
        db.sql("DELETE FROM user_sessions WHERE user_id=?").param(id).update();
    }

    public Player requirePlayer(String authorization) {
        return db.sql("""
            SELECT u.id,u.display_name,u.game_id,u.is_platform_admin FROM user_sessions s JOIN app_users u ON u.id=s.user_id
            WHERE s.token_hash=? AND s.surface=? AND s.expires_at>UTC_TIMESTAMP(6) AND u.status='active'
            """).params(tokenHash(authorization),surface.name())
            .query((rs, row) -> new Player(rs.getLong(1), rs.getString(2), rs.getString(3), rs.getBoolean(4))).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "请先登录"));
    }

    public boolean canManageEvent(Long actor, long organizer) {
        if (actor==null || actor==0) return false;
        if (actor==organizer) return true;
        return db.sql("SELECT is_platform_admin FROM app_users WHERE id=? AND status='active'")
            .param(actor).query(Boolean.class).optional().orElse(false);
    }

    public Player requireAdministrator(String authorization) {
        if (!surface.admin()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "记录不存在");
        }
        Player player = requirePlayer(authorization);
        if (!player.platformAdmin()) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "仅平台管理员可操作");
        }
        return player;
    }

    public Player requireGameId(String authorization) {
        Player player = requirePlayer(authorization);
        if (player.gameId() == null) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "请先登记国服游戏 ID");
        }
        return player;
    }

    private static Profile profile(Player player) {
        return new Profile(Long.toString(player.id()), player.displayName(), player.gameId(), player.platformAdmin());
    }

    private static byte[] tokenHash(String authorization) {
        if (authorization == null || !authorization.matches("Bearer [A-Za-z0-9_-]{43}")) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "请先登录");
        }
        return hash(authorization.substring(7));
    }

    private static byte[] hash(String value) {
        try {
            return MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.US_ASCII));
        } catch (NoSuchAlgorithmException error) {
            throw new IllegalStateException(error);
        }
    }

    public static String validateGameId(String value) {
        if (value == null || value.length() > 100
            || !value.matches("(?U)[^#\\s\\p{Cc}]+#[0-9]+")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "请输入完整的战网 ID，例如 麦芽#2026");
        }
        return value;
    }

    private static void validatePassword(String password) {
        if (password.getBytes(StandardCharsets.UTF_8).length > 72) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "密码不得超过 72 字节");
        }
    }
}
