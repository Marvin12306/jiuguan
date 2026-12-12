package cn.jiuguan;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.util.Set;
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
    private static final Set<String> ADMIN_PUBLIC = Set.of("/", "/style.css", "/live.css", "/dialog-ui.js", "/prize-pool-ui.js", "/event-round-schedule.js", "/date-time-ui.js",
        "/vendor/vue.js", "/vendor/element-ui.js", "/vendor/element-ui.css",
        "/vendor/fonts/element-icons.woff", "/vendor/fonts/element-icons.ttf",
        "/api/v1/auth/login", "/api/v1/auth/logout", "/api/v1/me");
    private final String name;
    private final AuthThrottle throttle;

    public WebSurface(@Value("${jiuguan.surface:player}") String name, AuthThrottle throttle) {
        if (!Set.of("player","admin").contains(name))
            throw new IllegalArgumentException("JIUGUAN_SURFACE must be player or admin");
        this.name = name;
        this.throttle = throttle;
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
        // 放在 surface 拦截器之后：先让管理端路径返回 404，再对登录接口计数。
        registry.addInterceptor(throttle).addPathPatterns("/api/v1/auth/**");
    }
}

@Configuration
@EnableScheduling
@ConditionalOnProperty(name="jiuguan.surface", havingValue="player", matchIfMissing=true)
class PlayerScheduling {}

