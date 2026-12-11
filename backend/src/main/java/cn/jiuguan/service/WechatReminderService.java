package cn.jiuguan.service;

import cn.jiuguan.common.Problems;
import cn.jiuguan.dto.WechatReminderOption;
import cn.jiuguan.mapper.WechatReminderMapper;
import cn.jiuguan.mapper.model.CarEligibilityRow;
import cn.jiuguan.mapper.model.CarReminderDueRow;
import cn.jiuguan.mapper.model.CarReminderStatusRow;
import cn.jiuguan.mapper.model.EventReminderDueRow;
import cn.jiuguan.mapper.model.EventReminderStatusRow;
import cn.jiuguan.mapper.model.ReminderDeliveryRow;
import java.net.http.HttpClient;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.HashMap;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClient;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 微信订阅提醒：车队定时提醒、车队满员提醒、赛事开赛提醒。
 *
 * <p>投递靠状态机推进：pending → sending → sent/failed/expired。
 * 抢占和落状态都是带前置条件的 UPDATE，同一条提醒不会被两个进程同时发出去。
 * 网络结果不明时一律记为 failed，宁可少发也不重复发——订阅授权是一次性的。
 *
 * <p>这里不加事务：抢占、发请求、落状态必须各自独立提交，否则一次网络超时会连状态一起回滚。
 */
@Service
public class WechatReminderService {
    private static final DateTimeFormatter BEIJING = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm")
        .withZone(ZoneId.of("Asia/Shanghai"));
    private static final DateTimeFormatter BEIJING_DATE = DateTimeFormatter.ofPattern("yyyy年M月d日 HH:mm")
        .withZone(ZoneId.of("Asia/Shanghai"));
    /** access_token 失效类错误：微信明确拒绝了请求，消息没发出去，重试是安全的。 */
    private static final Set<Integer> TOKEN_ERRORS = Set.of(40001, 40014, 42001);

    private final WechatReminderMapper reminders;
    private final AccountService accounts;
    private final RestClient wechat;
    private final JsonMapper json = JsonMapper.builder().build();
    private final String appId;
    private final String secret;
    private final Template scheduled;
    private final Template full;
    private final Template legacyFull;
    private String accessToken;
    private Instant tokenExpires = Instant.EPOCH;

    public WechatReminderService(WechatReminderMapper reminders, AccountService accounts,
                                 @Value("${JIUGUAN_WECHAT_API_ORIGIN:https://api.weixin.qq.com}") String apiOrigin,
                                 @Value("${JIUGUAN_WECHAT_APP_ID:}") String appId,
                                 @Value("${JIUGUAN_WECHAT_APP_SECRET:}") String secret,
                                 @Value("${JIUGUAN_WECHAT_CAR_TEMPLATE_ID:}") String template,
                                 @Value("${JIUGUAN_WECHAT_CAR_TITLE_FIELD:}") String titleField,
                                 @Value("${JIUGUAN_WECHAT_CAR_TIME_FIELD:}") String timeField,
                                 @Value("${JIUGUAN_WECHAT_CAR_FULL_TEMPLATE_ID:}") String fullTemplate,
                                 @Value("${JIUGUAN_WECHAT_CAR_FULL_TITLE_FIELD:}") String fullTitleField,
                                 @Value("${JIUGUAN_WECHAT_CAR_FULL_TIME_FIELD:}") String fullTimeField) {
        this.reminders = reminders;
        this.accounts = accounts;
        this.appId = appId;
        this.secret = secret;
        this.scheduled = new Template(template, titleField, timeField, false);
        this.legacyFull = new Template(fullTemplate, fullTitleField, fullTimeField, true);
        // 定时模板可用时，满员提醒复用同一个模板（旧版单独配的满员模板只作兜底）。
        this.full = enabled(scheduled) ? new Template(template, titleField, timeField, true) : legacyFull;
        var factory = new JdkClientHttpRequestFactory(
            HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(4)).build());
        factory.setReadTimeout(Duration.ofSeconds(4));
        this.wechat = RestClient.builder().baseUrl(apiOrigin).requestFactory(factory).build();
    }

    private record Template(String id, String titleField, String timeField, boolean full) {
        String kind() {
            return full ? "full" : "scheduled";
        }
    }

    private record Delivery(String openId, String title, Instant time) {}

    private record Eligible(Template template, boolean hasRoom) {}

    // ---------- 订阅入口 ----------

    /**
     * 车队提醒的订阅入口。
     *
     * <p>不可订阅时在 reason 里说明原因，让前端能对未订阅的用户给出准确提示。
     * 车队不存在也按 closed 处理，不抛 404——前端用同一个入口展示提示。
     */
    public WechatReminderOption option(long id, String authorization) {
        long user = accounts.requirePlayer(authorization).id();
        CarReminderStatusRow status = reminders.selectCarReminderStatus(appId, id, user);
        if (status == null) return new WechatReminderOption(null, false, null, "closed");
        if (!Boolean.TRUE.equals(status.open())) return new WechatReminderOption(null, false, null, "closed");
        if (!Boolean.TRUE.equals(status.member())) return new WechatReminderOption(null, false, null, "not_member");
        if (!Boolean.TRUE.equals(status.wechat())) return new WechatReminderOption(null, false, null, "no_wechat");
        Template template = Boolean.TRUE.equals(status.unscheduled()) ? full : scheduled;
        if (!enabled(template)) return new WechatReminderOption(null, false, null, "unconfigured");
        boolean subscribed = subscribed(id, user, template);
        boolean hasRoom = Boolean.TRUE.equals(status.hasRoom());
        // 满员时不能再订阅满员提醒，但已订阅的仍要如实报告。
        return new WechatReminderOption(!subscribed && hasRoom ? template.id() : null, subscribed, template.kind(),
            !subscribed && !hasRoom ? "full" : null);
    }

    public void subscribe(long id, String authorization) {
        long user = accounts.requirePlayer(authorization).id();
        Eligible choice = eligible(id, user).filter(Eligible::hasRoom)
            .orElseThrow(() -> Problems.of(HttpStatus.CONFLICT, "当前约局不可订阅微信提醒"));
        if (subscribed(id, user, choice.template())) return;
        reminders.insertCarSubscription(id, user, appId, choice.template().id());
    }

    /** 赛事开赛提醒的订阅入口。reason 语义同 {@link #option}。 */
    public WechatReminderOption eventOption(long id, String authorization) {
        long user = accounts.requirePlayer(authorization).id();
        EventReminderStatusRow status = reminders.selectEventReminderStatus(appId, id, user);
        if (status == null) return new WechatReminderOption(null, false, null, "closed");
        if (!Boolean.TRUE.equals(status.open())) return new WechatReminderOption(null, false, null, "closed");
        if (!Boolean.TRUE.equals(status.confirmed()))
            return new WechatReminderOption(null, false, null, "not_member");
        if (!Boolean.TRUE.equals(status.wechat())) return new WechatReminderOption(null, false, null, "no_wechat");
        if (!enabled(scheduled)) return new WechatReminderOption(null, false, null, "unconfigured");
        boolean subscribed = reminders.existsEventSubscription(id, user, appId, scheduled.id());
        return new WechatReminderOption(subscribed ? null : scheduled.id(), subscribed, "event");
    }

    public void subscribeToEvent(long id, String authorization) {
        long user = accounts.requirePlayer(authorization).id();
        if (!canSubscribeToEvent(id, user))
            throw Problems.of(HttpStatus.CONFLICT, "当前赛事不可订阅开赛提醒");
        reminders.insertEventSubscription(id, user, appId, scheduled.id());
    }

    private boolean subscribed(long id, long user, Template template) {
        return reminders.existsCarSubscription(id, user, appId, template.id(),
            template.full() ? legacyFull.id() : template.id());
    }

    private boolean canSubscribeToEvent(long id, long user) {
        return enabled(scheduled) && reminders.canSubscribeToEvent(appId, id, user);
    }

    private Optional<Eligible> eligible(long id, long user) {
        CarEligibilityRow row = reminders.selectCarEligibility(appId, id, user);
        if (row == null) return Optional.empty();
        Eligible choice = new Eligible(Boolean.TRUE.equals(row.unscheduled()) ? full : scheduled,
            Boolean.TRUE.equals(row.hasRoom()));
        return enabled(choice.template()) ? Optional.of(choice) : Optional.empty();
    }

    // ---------- 定时投递 ----------

    /** 扫一遍到点的提醒并投递。由定时任务调用。 */
    public void sendDue() {
        if (enabled(scheduled)) {
            scan(scheduled);
            scanEvents();
        }
        if (enabled(full)) scan(full);
        if (!legacyFull.id().equals(full.id()) && enabled(legacyFull)) scan(legacyFull);
        if (!enabled(scheduled) && !enabled(full)) return;
        reminders.expireCarReminders();
    }

    private void scan(Template template) {
        for (CarReminderDueRow entry : reminders.selectDueCarReminders(appId, template.id(), template.full())) {
            deliver(entry, template);
        }
    }

    private void deliver(CarReminderDueRow entry, Template template) {
        if (update(entry, template, "sending", "pending") == 0) return;
        String outcome = "failed";
        try {
            ReminderDeliveryRow row = reminders.selectCarDelivery(appId, entry.carId(), entry.userId(),
                template.full());
            if (row == null) outcome = stillAwaitingFull(entry, template) ? "pending" : "expired";
            else if (send("cars", entry.carId(), toDelivery(row), template)) outcome = "sent";
        } catch (TokenUnavailable unavailable) {
            // 拿不到 token 时微信侧一次请求都没发出，订阅授权原样保留，退回 pending 等下一轮重试。
            outcome = "pending";
        } catch (RuntimeException ignored) {
            // 请求已发出但结果不明，保持终态，避免同一次订阅被发两次。
        } finally {
            update(entry, template, outcome, "sending");
        }
    }

    private boolean stillAwaitingFull(CarReminderDueRow entry, Template template) {
        return template.full() && eligible(entry.carId(), entry.userId()).filter(Eligible::hasRoom).isPresent();
    }

    private int update(CarReminderDueRow entry, Template template, String next, String previous) {
        return reminders.updateCarReminderState(next, entry.carId(), entry.userId(), appId, template.id(), previous);
    }

    private void scanEvents() {
        reminders.expireEventReminders();
        for (EventReminderDueRow entry : reminders.selectDueEventReminders(appId, scheduled.id())) {
            if (reminders.claimEventReminder(entry.eventId(), entry.userId(), appId, scheduled.id()) == 0) continue;
            String outcome = "failed";
            try {
                Delivery payload = new Delivery(entry.openId(), entry.title(), entry.time().toInstant(ZoneOffset.UTC));
                if (send("events", entry.eventId(), payload, scheduled)) outcome = "sent";
            } catch (TokenUnavailable unavailable) {
                // 同 deliver：授权没被消耗，退回 pending 等下一轮。
                outcome = "pending";
            } catch (RuntimeException ignored) {
                // 结果不明的投递不能消耗掉另一次订阅授权。
            } finally {
                reminders.finishEventReminder(outcome, entry.eventId(), entry.userId(), appId, scheduled.id());
            }
        }
    }

    private static Delivery toDelivery(ReminderDeliveryRow row) {
        return new Delivery(row.openId(), row.title(), row.time().toInstant(ZoneOffset.UTC));
    }

    // ---------- 微信接口 ----------

    private boolean send(String type, long id, Delivery delivery, Template template) {
        String clean = delivery.title().strip();
        int length = clean.codePointCount(0, clean.length());
        String title = clean.substring(0, clean.offsetByCodePoints(0, Math.min(20, length)));
        var data = new HashMap<String, Map<String, String>>();
        data.put(template.titleField(), Map.of("value", title));
        if (!template.timeField().isBlank()) {
            var formatter = template.timeField().startsWith("date") ? BEIJING_DATE : BEIJING;
            data.put(template.timeField(), Map.of("value", formatter.format(delivery.time())));
        }
        String body = wechat.post().uri(builder -> builder.path("/cgi-bin/message/subscribe/send")
                .queryParam("access_token", "{token}").build(token()))
            .body(Map.of("touser", delivery.openId(), "template_id", template.id(),
                "page", "pages/detail/index?type=" + type + "&id=" + id, "data", data))
            .retrieve().body(String.class);
        JsonNode response = json.readTree(body);
        int errcode = response.path("errcode").asInt(-1);
        if (errcode == 0) return true;
        // 40001/40014/42001 都是 access_token 失效：微信明确拒绝了这次请求，消息没发出去，
        // 订阅授权原样保留，丢掉缓存的 token 重发一次是安全的。
        if (TOKEN_ERRORS.contains(errcode)) {
            invalidateToken();
            String retry = wechat.post().uri(builder -> builder.path("/cgi-bin/message/subscribe/send")
                    .queryParam("access_token", "{token}").build(token()))
                .body(Map.of("touser", delivery.openId(), "template_id", template.id(),
                    "page", "pages/detail/index?type=" + type + "&id=" + id, "data", data))
                .retrieve().body(String.class);
            return json.readTree(retry).path("errcode").asInt(-1) == 0;
        }
        return false;
    }

    private synchronized void invalidateToken() {
        tokenExpires = Instant.EPOCH;
    }

    private synchronized String token() {
        if (Instant.now().isBefore(tokenExpires)) return accessToken;
        String body = wechat.post().uri("/cgi-bin/stable_token")
            .body(Map.of("grant_type", "client_credential", "appid", appId, "secret", secret))
            .retrieve().body(String.class);
        JsonNode response = json.readTree(body);
        accessToken = response.path("access_token").asString("");
        // 抛专用异常：调用方据此区分「微信侧根本没收到请求」和「请求发出但结果不明」。
        // 前者订阅授权没被消耗，可以安全重试；后者必须保持终态，避免重复发送。
        if (accessToken.isBlank())
            throw new TokenUnavailable("WeChat access token unavailable: " + response.path("errmsg").asString(""));
        tokenExpires = Instant.now().plusSeconds(Math.max(1, response.path("expires_in").asInt(7200) - 120));
        return accessToken;
    }

    /** 拿不到 access_token：请求尚未发出，订阅授权未被消耗。 */
    private static final class TokenUnavailable extends RuntimeException {
        TokenUnavailable(String message) {
            super(message);
        }
    }

    /** 模板字段名必须是微信规定的 thingN / timeN / dateN，配错就不发，免得发出半截消息。 */
    private boolean enabled(Template template) {
        return !appId.isBlank() && !secret.isBlank() && !template.id().isBlank()
            && template.titleField().matches("thing[0-9]+")
            && (template.timeField().matches("time[0-9]+|date[0-9]+")
                || template.full() && template.timeField().isBlank());
    }
}
