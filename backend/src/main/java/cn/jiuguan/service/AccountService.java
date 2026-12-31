package cn.jiuguan.service;

import cn.jiuguan.WebSurface;
import cn.jiuguan.common.Player;
import cn.jiuguan.common.Problems;
import cn.jiuguan.dto.AccountGameId;
import cn.jiuguan.dto.AccountLogin;
import cn.jiuguan.dto.AccountPasswordChange;
import cn.jiuguan.dto.AccountProfile;
import cn.jiuguan.dto.AccountRegister;
import cn.jiuguan.dto.AccountSession;
import cn.jiuguan.dto.AccountWebLoginStatus;
import cn.jiuguan.dto.AccountWebPassword;
import cn.jiuguan.dto.AccountWechatSession;
import cn.jiuguan.entity.AppUser;
import cn.jiuguan.mapper.AppUserMapper;
import cn.jiuguan.mapper.AuditEventMapper;
import cn.jiuguan.mapper.AuthIdentityMapper;
import cn.jiuguan.mapper.UserSessionMapper;
import cn.jiuguan.mapper.WebCredentialMapper;
import cn.jiuguan.mapper.model.LoginCredential;
import cn.jiuguan.mapper.model.SessionPlayer;
import cn.jiuguan.mapper.model.WechatAccount;
import cn.jiuguan.mapper.model.WechatTarget;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.Locale;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 账号：注册、登录、会话签发与校验、战网 ID 登记、网页密码、微信绑定。
 *
 * <p>这个类同时是全项目的鉴权入口——{@link #requirePlayer}、
 * {@link #requireAdministrator}、{@link #requireGameId} 被各业务 Service 调用，
 * 拿到的 {@link Player} 带着登录者 ID 和权限位。
 *
 * <p>令牌只在库里存 SHA-256 摘要，明文只在登录响应里出现一次。
 */
@Service
public class AccountService {
    /** 会话有效期，与 {@code UserSessionMapper.insert} 里的 INTERVAL 保持一致。 */
    private static final long SESSION_SECONDS = 43200;

    private final AppUserMapper users;
    private final AuthIdentityMapper identities;
    private final WebCredentialMapper credentials;
    private final UserSessionMapper sessions;
    private final AuditEventMapper audits;
    private final WebSurface surface;
    private final SecureRandom random = new SecureRandom();
    private final BCryptPasswordEncoder passwords = new BCryptPasswordEncoder();
    /** 账号不存在时也走一次比对，避免用响应时间探测登录名是否已注册。 */
    private final String dummyHash = passwords.encode("unused-password");

    public AccountService(AppUserMapper users, AuthIdentityMapper identities, WebCredentialMapper credentials,
                          UserSessionMapper sessions, AuditEventMapper audits, WebSurface surface) {
        this.users = users;
        this.identities = identities;
        this.credentials = credentials;
        this.sessions = sessions;
        this.audits = audits;
        this.surface = surface;
    }

    // ---- 注册与登录 ----

    @Transactional
    public AccountProfile register(AccountRegister input) {
        validatePassword(input.password());
        String gameId = validateGameId(input.gameId());
        long id;
        try {
            var user = new AppUser();
            user.setDisplayName(gameId);
            user.setGameId(gameId);
            users.insert(user);
            id = user.getId();
        } catch (DuplicateKeyException conflict) {
            throw Problems.of(HttpStatus.CONFLICT,
                "该战网 ID 已注册。若使用微信注册，请在小程序内开通网页登录");
        }
        identities.insertWeb(id, input.username().toLowerCase(Locale.ROOT));
        credentials.insert(id, passwords.encode(input.password()));
        return profile(new Player(id, gameId, gameId, false));
    }

    @Transactional
    public AccountSession login(AccountLogin input) {
        validatePassword(input.password());
        String identifier = input.username().strip();
        boolean byGameId = identifier.contains("#");
        String lookup = identifier.toLowerCase(Locale.ROOT);
        LoginCredential credential = byGameId
            ? users.selectCredentialByGameId(lookup)
            : users.selectCredentialByUsername(lookup);
        boolean matched = passwords.matches(input.password(),
            credential == null ? dummyHash : credential.passwordHash());
        if (!matched || credential == null || !credential.status().equals("active"))
            throw Problems.of(HttpStatus.UNAUTHORIZED, "账号或密码错误");
        if (surface.admin() && !credential.administrator())
            throw Problems.of(HttpStatus.FORBIDDEN, "仅平台管理员可登录");
        return issueSession(credential.id());
    }

    private AccountSession issueSession(long id) {
        byte[] bytes = new byte[32];
        random.nextBytes(bytes);
        String token = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        sessions.insert(hash(token), id, surface.name());
        return new AccountSession(token, SESSION_SECONDS);
    }

    public void logout(String authorization) {
        sessions.deleteByToken(tokenHash(authorization), surface.name());
    }

    // ---- 微信 ----

    /**
     * 微信换票登录。首次登录要补战网 ID；战网 ID 已被网页账号占用时，
     * 要用原账号密码确认后才能绑。
     */
    @Transactional
    public AccountWechatSession wechatLogin(String appId, String openId, String gameId, String password) {
        WechatAccount account = users.selectWechatAccount(appId, openId);
        if (account != null) {
            if (!account.status().equals("active"))
                throw Problems.of(HttpStatus.FORBIDDEN, "该账号当前不可登录");
            return new AccountWechatSession(issueSession(account.id()).token(), false, false);
        }
        if (gameId == null) return new AccountWechatSession(null, true, false);
        String tag = validateGameId(gameId);
        WechatTarget target = users.selectWechatTarget(appId, tag.toLowerCase(Locale.ROOT));
        if (target != null) {
            if (!target.status().equals("active"))
                throw Problems.of(HttpStatus.FORBIDDEN, "该账号当前不可登录");
            if (target.linked())
                throw Problems.of(HttpStatus.CONFLICT, "该战网 ID 已绑定其他微信");
            if (target.passwordHash() == null)
                throw Problems.of(HttpStatus.CONFLICT, "该账号无法通过密码绑定，请联系管理员");
            if (password == null) return new AccountWechatSession(null, false, true);
            validatePassword(password);
            if (!passwords.matches(password, target.passwordHash()))
                throw Problems.of(HttpStatus.BAD_REQUEST, "原账号密码不正确");
            identities.insertWechat(target.id(), appId, openId);
            return new AccountWechatSession(issueSession(target.id()).token(), false, false);
        }
        if (password != null)
            throw Problems.of(HttpStatus.CONFLICT, "账号状态已变化，请重新选择战网 ID");
        var user = new AppUser();
        user.setDisplayName(tag);
        user.setGameId(tag);
        users.insert(user);
        identities.insertWechat(user.getId(), appId, openId);
        return new AccountWechatSession(issueSession(user.getId()).token(), false, false);
    }

    /** 已登录账号在网页端绑定微信。 */
    @Transactional
    public void bindWechat(String authorization, String appId, String openId) {
        long id = requireGameId(authorization).id();
        users.selectIdForUpdate(id);
        // 加锁后重新校验：等锁期间账号可能已被限制或改了战网 ID。
        requireGameId(authorization);
        if (!identities.existsWechat(id, appId, openId)) identities.insertWechat(id, appId, openId);
    }

    // ---- 自己的账号 ----

    public AccountProfile me(String authorization) {
        return profile(surface.admin() ? requireAdministrator(authorization) : requirePlayer(authorization));
    }

    public AccountProfile updateGameId(String authorization, AccountGameId input) {
        Player player = requirePlayer(authorization);
        String gameId = validateGameId(input.gameId());
        try {
            users.update(null, new LambdaUpdateWrapper<AppUser>()
                .eq(AppUser::getId, player.id())
                .set(AppUser::getGameId, gameId)
                .set(AppUser::getDisplayName, gameId));
        } catch (DuplicateKeyException conflict) {
            throw Problems.of(HttpStatus.CONFLICT, "该战网 ID 已被登记注册");
        }
        return profile(new Player(player.id(), gameId, gameId, player.platformAdmin()));
    }

    public AccountWebLoginStatus webLoginStatus(String authorization) {
        return new AccountWebLoginStatus(credentials.exists(requirePlayer(authorization).id()));
    }

    /** 微信账号首次开通网页登录。 */
    @Transactional
    public AccountWebLoginStatus enableWebLogin(String authorization, AccountWebPassword input) {
        var player = requireGameId(authorization);
        if (!Boolean.TRUE.equals(users.selectWebLoginEligible(player.id())))
            throw Problems.of(HttpStatus.FORBIDDEN, "请使用已绑定微信的账号开通网页登录");
        if (credentials.exists(player.id()))
            throw Problems.of(HttpStatus.CONFLICT, "此账号已设有网页密码");
        validatePassword(input.password());
        credentials.insert(player.id(), passwords.encode(input.password()));
        return new AccountWebLoginStatus(true);
    }

    @Transactional
    public void changeOwnPassword(String authorization, AccountPasswordChange input, boolean administrator) {
        var actor = administrator ? requireAdministrator(authorization) : requirePlayer(authorization);
        if (!administrator && actor.platformAdmin())
            throw Problems.of(HttpStatus.FORBIDDEN, "请在管理后台修改管理员密码");
        validatePassword(input.currentPassword());
        validatePassword(input.newPassword());
        String hash = credentials.selectHashForUpdate(actor.id());
        if (hash == null) throw Problems.of(HttpStatus.CONFLICT, "当前账号未设置网页密码");
        // 读哈希到写回之间重新校验会话，避免拿旧令牌在密码已变的情况下继续操作。
        if (administrator) requireAdministrator(authorization);
        else requirePlayer(authorization);
        if (!passwords.matches(input.currentPassword(), hash))
            throw Problems.of(HttpStatus.BAD_REQUEST, "当前密码不正确");
        if (passwords.matches(input.newPassword(), hash))
            throw Problems.of(HttpStatus.BAD_REQUEST, "新密码需要与当前密码不同");
        replacePassword(actor.id(), input.newPassword());
        audits.insertPasswordChanged(actor.id(),
            administrator ? "admin.password_changed" : "player.password_changed",
            Long.toString(actor.id()));
    }

    /** 覆盖密码并清掉该账号的全部会话。运营重置密码也走这里。 */
    @Transactional
    public void replacePassword(long id, String password) {
        validatePassword(password);
        if (credentials.updateHash(id, passwords.encode(password)) == 0)
            throw Problems.of(HttpStatus.CONFLICT, "当前账号未设置网页密码");
        sessions.deleteByUser(id);
    }

    // ---- 鉴权入口 ----

    private record Authenticated(byte[] digest, Player player) {}

    public Player requirePlayer(String authorization) {
        var attributes = org.springframework.web.context.request.RequestContextHolder.getRequestAttributes();
        String key = AccountService.class.getName() + ".player";
        byte[] digest = tokenHash(authorization);
        if (attributes != null && attributes.getAttribute(key, 0) instanceof Authenticated cached
            && java.util.Arrays.equals(cached.digest(), digest)) return cached.player();
        SessionPlayer row = sessions.selectPlayer(digest, surface.name());
        if (row == null) throw Problems.of(HttpStatus.UNAUTHORIZED, "请先登录");
        var player = new Player(row.id(), row.displayName(), row.gameId(), row.platformAdmin());
        if (attributes != null) attributes.setAttribute(key, new Authenticated(digest, player), 0);
        return player;
    }

    /** 是否能管理某个赛事：主办方本人，或正常状态的平台管理员。 */
    public boolean canManageEvent(Long actor, long organizer) {
        if (actor == null || actor == 0) return false;
        if (actor == organizer) return true;
        return Boolean.TRUE.equals(users.selectActiveAdministrator(actor));
    }

    public Player requireAdministrator(String authorization) {
        if (!surface.admin()) throw Problems.of(HttpStatus.NOT_FOUND, "记录不存在");
        Player player = requirePlayer(authorization);
        if (!player.platformAdmin()) throw Problems.of(HttpStatus.FORBIDDEN, "仅平台管理员可操作");
        return player;
    }

    public Player requireGameId(String authorization) {
        Player player = requirePlayer(authorization);
        if (player.gameId() == null) throw Problems.of(HttpStatus.FORBIDDEN, "请先登记国服游戏 ID");
        return player;
    }

    // ---- 工具 ----

    private AccountProfile profile(Player player) {
        return new AccountProfile(Long.toString(player.id()), player.displayName(), player.gameId(),
            player.platformAdmin(), Boolean.TRUE.equals(users.selectCarCreationAllowed(player.id(), false)));
    }

    /** 从 Authorization 头取出令牌摘要；格式不对直接 401，不进数据库。 */
    private static byte[] tokenHash(String authorization) {
        if (authorization == null || !authorization.matches("Bearer [A-Za-z0-9_-]{43}"))
            throw Problems.of(HttpStatus.UNAUTHORIZED, "请先登录");
        return hash(authorization.substring(7));
    }

    private static byte[] hash(String value) {
        try {
            return MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.US_ASCII));
        } catch (NoSuchAlgorithmException error) {
            throw new IllegalStateException(error);
        }
    }

    /** 战网 ID 形如「昵称#数字」。这里只做格式校验，唯一性靠库上的唯一索引。 */
    public static String validateGameId(String value) {
        if (value == null || value.length() > 100 || !value.matches("(?U)[^#\\s\\p{Cc}]+#[0-9]+"))
            throw Problems.of(HttpStatus.BAD_REQUEST, "请输入完整的战网 ID，例如 麦芽#2026");
        return value;
    }

    /** BCrypt 只取前 72 字节，超长的密码会被静默截断，所以提前拒绝。 */
    private static void validatePassword(String password) {
        if (password.getBytes(StandardCharsets.UTF_8).length > 72)
            throw Problems.of(HttpStatus.BAD_REQUEST, "密码不得超过 72 字节");
    }
}
