package cn.jiuguan;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.HandlerInterceptor;

/**
 * 登录类接口的固定窗口限流：同一来源 IP 每分钟最多 {@code jiuguan.auth.rate-limit-per-minute} 次。
 *
 * <p>这是进程内实现，目的是挡住针对 BCrypt 的暴力破解和批量注册。
 * 玩家端与管理端各自一个进程，计数不共享；如果将来多实例部署，需要把限流挪到 nginx 或共享存储。
 */
@Component
class AuthThrottle implements HandlerInterceptor {
    private static final Map<String, String> GUARDED = Map.of(
        "/api/v1/auth/login", "login",
        "/api/v1/auth/register", "register",
        "/api/v1/auth/wechat", "wechat");
    private static final long WINDOW_MILLIS = 60_000L;
    private static final int MAX_TRACKED = 20_000;

    private final Map<String, Window> windows = new ConcurrentHashMap<>();
    private final int limit;

    AuthThrottle(@Value("${jiuguan.auth.rate-limit-per-minute:10}") int limit) {
        this.limit = Math.max(1, limit);
    }

    private record Window(long start, AtomicInteger count) {}

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) {
        String scope = GUARDED.get(request.getServletPath());
        if (scope == null || !"POST".equals(request.getMethod())) return true;
        long now = System.currentTimeMillis();
        if (windows.size() > MAX_TRACKED) evict(now);
        Window window = windows.compute(scope + "|" + clientIp(request),
            (key, current) -> current == null || now - current.start() >= WINDOW_MILLIS
                ? new Window(now, new AtomicInteger())
                : current);
        if (window.count().incrementAndGet() > limit) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "操作过于频繁，请一分钟后再试");
        }
        return true;
    }

    /** 只有本机反代过来的请求才信任转发头，避免客户端伪造来源 IP 绕过限流。 */
    static String clientIp(HttpServletRequest request) {
        String remote = request.getRemoteAddr();
        if (!"127.0.0.1".equals(remote) && !"::1".equals(remote) && !"0:0:0:0:0:0:0:1".equals(remote)) return remote;
        String forwarded = request.getHeader("X-Forwarded-For");
        if (forwarded != null && !forwarded.isBlank()) {
            String first = forwarded.split(",")[0].strip();
            if (!first.isEmpty()) return first;
        }
        String real = request.getHeader("X-Real-IP");
        return real == null || real.isBlank() ? remote : real.strip();
    }

    @Scheduled(fixedDelayString = "${jiuguan.auth.throttle-sweep-ms:300000}", initialDelayString = "300000")
    void sweep() {
        evict(System.currentTimeMillis());
    }

    private void evict(long now) {
        windows.entrySet().removeIf(entry -> now - entry.getValue().start() >= WINDOW_MILLIS);
    }
}
