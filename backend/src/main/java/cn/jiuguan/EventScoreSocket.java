package cn.jiuguan;

import jakarta.servlet.ServletContextEvent;
import jakarta.servlet.ServletContextListener;
import jakarta.websocket.*;
import jakarta.websocket.server.HandshakeRequest;
import jakarta.websocket.server.ServerContainer;
import jakarta.websocket.server.ServerEndpointConfig;
import java.io.IOException;
import java.net.URI;
import java.nio.ByteBuffer;
import java.util.List;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicBoolean;
import org.springframework.stereotype.Component;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

@Component
public class EventScoreSocket implements ServletContextListener {
    private final WebSurface surface;
    private final ConcurrentHashMap<ScoreChannel, ConcurrentHashMap<Session, Subscriber>> channels =
        new ConcurrentHashMap<>();

    private record ScoreChannel(String kind,long id) {}

    private final cn.jiuguan.mapper.UserSessionMapper sessions;
    private final java.util.concurrent.Semaphore slots = new java.util.concurrent.Semaphore(2048);
    private final ConcurrentHashMap<Long, Integer> counts = new ConcurrentHashMap<>();

    EventScoreSocket(WebSurface surface, cn.jiuguan.mapper.UserSessionMapper sessions) {
        this.sessions = sessions;
        this.surface = surface;
    }

    @Override
    public void contextInitialized(ServletContextEvent event) {
        if (surface.admin()) return;
        var container = (ServerContainer) event.getServletContext().getAttribute(ServerContainer.class.getName());
        if (container == null) throw new IllegalStateException("WebSocket container unavailable");
        try {
            container.addEndpoint(ServerEndpointConfig.Builder.create(ScoreEndpoint.class, "/ws/{kind}/{id}/scores")
                .configurator(new ServerEndpointConfig.Configurator() {
                    @Override
                    public void modifyHandshake(ServerEndpointConfig config, HandshakeRequest request, HandshakeResponse response) {
                        config.getUserProperties().put("sameOrigin", sameOrigin(request));
                    }

                    @Override
                    public <T> T getEndpointInstance(Class<T> type) {
                        return type.cast(new ScoreEndpoint());
                    }
                }).build());
        } catch (DeploymentException error) {
            throw new IllegalStateException("Could not register event score WebSocket", error);
        }
    }

    private static boolean sameOrigin(HandshakeRequest request) {
        try {
            String origin = request.getHeaders().getOrDefault("Origin", List.of("")).getFirst();
            String host = request.getHeaders().getOrDefault("Host", List.of("")).getFirst();
            // 浏览器和微信小程序都会带 Origin。不带的客户端一律拒绝，
            // 否则任何人都能无凭证探测车队/赛事是否存在与活跃度。
            // 握手失败时小程序会退回 refresh-version 轮询，不影响看成绩。
            if (origin.isEmpty() || host.isEmpty()) return false;
            var uri = URI.create(origin);
            return ("https".equals(uri.getScheme()) && "servicewechat.com".equals(uri.getRawAuthority()))
                || (("https".equals(uri.getScheme()) || "http".equals(uri.getScheme()))
                    && host.equalsIgnoreCase(uri.getRawAuthority()));
        } catch (IllegalArgumentException error) {
            return false;
        }
    }

    // 登录后的连接只传递刷新信号。
    void changedAfterCommit(long eventId) {
        changedAfterCommit("events",eventId);
    }

    public void changedAfterCommit(String kind,long id) {
        var channel = new ScoreChannel(kind,id);
        for (var synchronization : TransactionSynchronizationManager.getSynchronizations()) {
            if (synchronization instanceof Broadcast broadcast && broadcast.channel.equals(channel)) return;
        }
        TransactionSynchronizationManager.registerSynchronization(new Broadcast(channel));
    }

    private class Broadcast implements TransactionSynchronization {
        private final ScoreChannel channel;

        Broadcast(ScoreChannel channel) {
            this.channel = channel;
        }

        @Override
        public void afterCommit() {
            var members = channels.get(channel);
            if (members!=null) members.values().forEach(Subscriber::signal);
        }
    }

    @Scheduled(fixedDelay=25000)
    void heartbeat() {
        channels.values().forEach(members -> members.values().forEach(Subscriber::heartbeat));
    }

    public class ScoreEndpoint extends Endpoint {
        private volatile Subscriber subscriber;

        @Override
        public void onOpen(Session session, EndpointConfig config) {
            String kind = session.getPathParameters().get("kind");
            String id = session.getPathParameters().get("id");
            if (!Boolean.TRUE.equals(config.getUserProperties().get("sameOrigin"))
                    || !("cars".equals(kind) || "events".equals(kind)) || id == null || !id.matches("[1-9][0-9]{0,17}")) {
                close(session);
                return;
            }
            if (!slots.tryAcquire()) { close(session); return; }
            reserved.set(true);
            session.setMaxIdleTimeout(8000);
            session.setMaxTextMessageBufferSize(128);
            session.getAsyncRemote().setSendTimeout(5000);
            var channel = new ScoreChannel(kind,Long.parseLong(id));
            session.addMessageHandler(String.class, message -> authenticate(session, channel, message));
        }

        private final AtomicBoolean reserved = new AtomicBoolean();

        private synchronized void authenticate(Session session, ScoreChannel channel, String message) {
            if (!reserved.get() || subscriber != null || !message.matches("[A-Za-z0-9_-]{43}")) {
                close(session);
                return;
            }
            byte[] digest;
            try {
                digest = java.security.MessageDigest.getInstance("SHA-256")
                    .digest(message.getBytes(java.nio.charset.StandardCharsets.UTF_8));
            } catch (java.security.NoSuchAlgorithmException impossible) {
                throw new IllegalStateException(impossible);
            }
            var user = sessions.selectPlayer(digest, surface.name());
            if (user == null) { close(session); return; }
            if (counts.merge(user.id(),1,Integer::sum) > 8) {
                releaseUser(user.id());
                close(session);
                return;
            }
            subscriber = new Subscriber(channel,session,user.id(),digest);
            session.setMaxIdleTimeout(120000);
            channels.compute(channel,(key,members) -> {
                if (members==null) members = new ConcurrentHashMap<>();
                members.put(session,subscriber);
                return members;
            });
            session.getAsyncRemote().sendText("ready");
        }

        private synchronized void cleanup() {
            if (!reserved.getAndSet(false)) return;
            slots.release();
            if (subscriber!=null) {
                subscriber.remove();
                releaseUser(subscriber.user);
            }
        }

        private void releaseUser(long user) {
            counts.computeIfPresent(user,(id,n)->n==1 ? null : n-1);
        }

        @Override
        public void onClose(Session session, CloseReason reason) {
            cleanup();
        }

        @Override
        public void onError(Session session, Throwable error) {
            cleanup();
            close(session);
        }
    }

    private static void close(Session session) {
        try { session.close(); } catch (IOException | IllegalStateException ignored) {}
    }

    private class Subscriber {
        private final ScoreChannel channel;
        private final Session session;
        private final AtomicBoolean pending = new AtomicBoolean();
        private final AtomicBoolean sending = new AtomicBoolean();

        private final long user;
        private final byte[] digest;

        Subscriber(ScoreChannel channel,Session session,long user,byte[] digest) {
            this.user = user;
            this.digest = digest;
            this.channel = channel;
            this.session = session;
        }

        void remove() {
            channels.computeIfPresent(channel,(key,members) -> {
                members.remove(session,this);
                return members.isEmpty() ? null : members;
            });
        }

        void disconnect() {
            remove();
            close(session);
        }

        void heartbeat() {
            try {
                if (sessions.selectPlayer(digest, surface.name()) == null) { disconnect(); return; }
                session.getAsyncRemote().sendPing(ByteBuffer.allocate(0));
            } catch (IOException | RuntimeException disconnected) {
                disconnect();
            }
        }

        void signal() {
            pending.set(true);
            flush();
        }

        private void flush() {
            if (!sending.compareAndSet(false,true)) return;
            if (!pending.getAndSet(false)) {
                sending.set(false);
                if (pending.get()) flush();
                return;
            }
            try {
                session.getAsyncRemote().sendText("scores-changed", result -> {
                    sending.set(false);
                    if (!result.isOK()) disconnect();
                    else if (pending.get()) flush();
                });
            } catch (RuntimeException disconnected) {
                disconnect();
            }
        }
    }
}
