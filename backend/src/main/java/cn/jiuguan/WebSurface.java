package cn.jiuguan;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.util.Set;
import cn.jiuguan.service.AccountService;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpStatus;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.ViewControllerRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

@Configuration
public class WebSurface implements WebMvcConfigurer {
    private static final Set<String> ADMIN_ASSETS = Set.of("/admin.html", "/admin.js", "/admin.css");
    private static final Set<String> ADMIN_PUBLIC = Set.of("/", "/style.css", "/live.css", "/dialog-ui.js", "/operations.js", "/prize-pool-ui.js", "/event-round-schedule.js", "/date-time-ui.js",
        "/event-reserves.js", "/event-console.js", "/tavern-ai.js", "/tavern-ai.css", "/vendor/vue.js", "/vendor/element-ui.js", "/vendor/element-ui.css",
        "/vendor/fonts/element-icons.woff", "/vendor/fonts/element-icons.ttf",
        "/api/v1/auth/login", "/api/v1/auth/logout", "/api/v1/me");
    /** 登录类接口是唯一允许匿名调用的入口：注册、登录、登出、微信换票。 */
    private static final String AUTH_PREFIX = "/api/v1/auth/";
    private final String name;
    private final AuthThrottle throttle;
    /**
     * 用 ObjectProvider 延迟取账号服务：AccountService 本身依赖 WebSurface，
     * 构造期直接注入会形成循环依赖，请求到来时再解析就没有这个问题。
     */
    private final ObjectProvider<AccountService> accounts;

    public WebSurface(@Value("${jiuguan.surface:player}") String name, AuthThrottle throttle,
                      ObjectProvider<AccountService> accounts) {
        if (!Set.of("player","admin").contains(name))
            throw new IllegalArgumentException("JIUGUAN_SURFACE must be player or admin");
        this.name = name;
        this.throttle = throttle;
        this.accounts = accounts;
    }

    public boolean admin() {
        return name.equals("admin");
    }

    public String name() {
        return name;
    }

    @Override
    public void addViewControllers(ViewControllerRegistry registry) {
        if (admin()) registry.addViewController("/").setViewName("forward:/admin.html");
    }

    @Override
    public void addInterceptors(InterceptorRegistry registry) {
        registry.addInterceptor(new HandlerInterceptor() {
            @Override
            public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) {
                String path = request.getServletPath();
                boolean adminApi = path.equals("/api/v1/admin") || path.startsWith("/api/v1/admin/");
                boolean allowed = admin() ? adminApi || ADMIN_ASSETS.contains(path) || ADMIN_PUBLIC.contains(path)
                    : !adminApi && !ADMIN_ASSETS.contains(path);
                if (!allowed) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "记录不存在");
                return true;
            }
        });
        // 统一登录校验：/api/v1 下除登录类接口外，一律要求当前端有有效会话。
        // 放在 surface 拦截器之后，管理端路径在玩家端仍先返回 404，不会被 401 顶掉。
        // 各业务 Service 里的 requirePlayer/requireAdministrator 保留，权限判断不受影响。
        registry.addInterceptor(new HandlerInterceptor() {
            @Override
            public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) {
                String path = request.getServletPath();
                if (path.startsWith(AUTH_PREFIX)) return true;
                accounts.getObject().requirePlayer(request.getHeader("Authorization"));
                return true;
            }
        }).addPathPatterns("/api/v1/**");
        // 放在 surface 拦截器之后：先让管理端路径返回 404，再对登录接口计数。
        registry.addInterceptor(throttle).addPathPatterns("/api/v1/auth/**");
    }
}

@Configuration
@EnableScheduling
@ConditionalOnProperty(name="jiuguan.surface", havingValue="player", matchIfMissing=true)
class PlayerScheduling {}

