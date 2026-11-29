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
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1")
class Accounts {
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
    record Login(@Pattern(regexp = "[a-zA-Z0-9_]{4,40}") @NotNull String username,
                 @NotNull @Size(min = 10, max = 72) String password) {}
    record GameId(String gameId) {}
    record Player(long id, String displayName, String gameId, boolean platformAdmin) {}
    record Profile(String id, String displayName, String gameId, boolean platformAdmin) {}
    record Session(String token, long expiresInSeconds) {}
    private record Credential(long id, String hash, String status, boolean administrator) {}

    @PostMapping("/auth/register")
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    Profile register(@RequestBody @Valid Register input) {
        validatePassword(input.password());
        String gameId = validateGameId(input.gameId());
        long id = Ids.insert(db.sql("INSERT INTO app_users(display_name,game_id) VALUES (?,?)").params(gameId,gameId));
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
        var credential = db.sql("""
            SELECT u.id,c.password_hash,u.status,u.is_platform_admin FROM auth_identities i
            JOIN web_credentials c ON c.user_id=i.user_id JOIN app_users u ON u.id=i.user_id
            WHERE i.provider='web' AND i.provider_scope='local' AND i.provider_subject=? FOR UPDATE
            """).param(input.username().toLowerCase(Locale.ROOT))
            .query((rs, row) -> new Credential(rs.getLong(1), rs.getString(2), rs.getString(3), rs.getBoolean(4))).optional();
        if (!passwords.matches(input.password(), credential.map(Credential::hash).orElse(dummyHash))
            || credential.isEmpty() || !credential.get().status().equals("active")) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "用户名或密码错误");
        }
        if (surface.admin() && !credential.get().administrator())
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "仅平台管理员可登录");
        byte[] bytes = new byte[32];
        random.nextBytes(bytes);
        String token = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        db.sql("INSERT INTO user_sessions(token_hash,user_id,surface,expires_at) VALUES (?,?,?,UTC_TIMESTAMP(6)+INTERVAL 12 HOUR)")
            .params(hash(token), credential.get().id(), surface.name()).update();
        return new Session(token, 43200);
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
        db.sql("UPDATE app_users SET game_id=?,display_name=? WHERE id=?").params(gameId,gameId,player.id()).update();
        return new Profile(Long.toString(player.id()), gameId, gameId, player.platformAdmin());
    }

    Player requirePlayer(String authorization) {
        return db.sql("""
            SELECT u.id,u.display_name,u.game_id,u.is_platform_admin FROM user_sessions s JOIN app_users u ON u.id=s.user_id
            WHERE s.token_hash=? AND s.surface=? AND s.expires_at>UTC_TIMESTAMP(6) AND u.status='active'
            """).params(tokenHash(authorization),surface.name())
            .query((rs, row) -> new Player(rs.getLong(1), rs.getString(2), rs.getString(3), rs.getBoolean(4))).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "请先登录"));
    }

    Player requireAdministrator(String authorization) {
        if (!surface.admin()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "记录不存在");
        }
        Player player = requirePlayer(authorization);
        if (!player.platformAdmin()) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "仅平台管理员可操作");
        }
        return player;
    }

    Player requireGameId(String authorization) {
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

    static String validateGameId(String value) {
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
