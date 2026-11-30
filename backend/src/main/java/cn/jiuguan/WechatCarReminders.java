package cn.jiuguan;

import java.net.http.HttpClient;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.Map;
import java.util.HashMap;
import java.util.Optional;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.client.RestClient;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

@RestController
@RequestMapping("/api/v1/cars/{id}/wechat-reminder")
class WechatCarReminders {
    private static final DateTimeFormatter BEIJING=DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm")
        .withZone(ZoneId.of("Asia/Shanghai"));
    private final JdbcClient db;
    private final Accounts accounts;
    private final RestClient wechat;
    private final JsonMapper json=JsonMapper.builder().build();
    private final String appId;
    private final String secret;
    private final Template scheduled;
    private final Template full;
    private String accessToken;
    private Instant tokenExpires=Instant.EPOCH;

    WechatCarReminders(JdbcClient db,Accounts accounts,
            @Value("${JIUGUAN_WECHAT_API_ORIGIN:https://api.weixin.qq.com}") String apiOrigin,
            @Value("${JIUGUAN_WECHAT_APP_ID:}") String appId,
            @Value("${JIUGUAN_WECHAT_APP_SECRET:}") String secret,
            @Value("${JIUGUAN_WECHAT_CAR_TEMPLATE_ID:}") String template,
            @Value("${JIUGUAN_WECHAT_CAR_TITLE_FIELD:}") String titleField,
            @Value("${JIUGUAN_WECHAT_CAR_TIME_FIELD:}") String timeField,
            @Value("${JIUGUAN_WECHAT_CAR_FULL_TEMPLATE_ID:}") String fullTemplate,
            @Value("${JIUGUAN_WECHAT_CAR_FULL_TITLE_FIELD:}") String fullTitleField,
            @Value("${JIUGUAN_WECHAT_CAR_FULL_TIME_FIELD:}") String fullTimeField) {
        this.db=db;
        this.accounts=accounts;
        this.appId=appId;
        this.secret=secret;
        this.scheduled=new Template(template,titleField,timeField,false);
        this.full=new Template(fullTemplate,fullTitleField,fullTimeField,true);
        var factory=new JdkClientHttpRequestFactory(HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(4)).build());
        factory.setReadTimeout(Duration.ofSeconds(4));
        this.wechat=RestClient.builder().baseUrl(apiOrigin).requestFactory(factory).build();
    }

    record Option(String templateId,boolean subscribed,String kind) {}
    private record Template(String id,String titleField,String timeField,boolean full) {
        String kind() {return full?"full":"scheduled";}
    }
    private record Due(long car,long user) {}
    private record Delivery(String openId,String title,Instant time) {}
    private record Eligible(Template template,boolean hasRoom) {}

    @GetMapping
    Option option(@PathVariable long id,@RequestHeader(value="Authorization",required=false) String auth) {
        long user=accounts.requirePlayer(auth).id();
        var available=eligible(id,user);
        if(available.isEmpty()) return new Option(null,false,null);
        var choice=available.get();
        var template=choice.template();
        boolean subscribed=db.sql("""
            SELECT EXISTS(SELECT 1 FROM car_wechat_reminders WHERE car_id=? AND user_id=? AND app_id=? AND template_id=?)
            """).params(id,user,appId,template.id()).query(Boolean.class).single();
        return new Option(!subscribed&&choice.hasRoom()?template.id():null,subscribed,template.kind());
    }

    @PostMapping
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void subscribe(@PathVariable long id,@RequestHeader(value="Authorization",required=false) String auth) {
        long user=accounts.requirePlayer(auth).id();
        var choice=eligible(id,user).filter(Eligible::hasRoom)
            .orElseThrow(()->new ResponseStatusException(HttpStatus.CONFLICT,"当前约局不可订阅微信提醒"));
        db.sql("""
            INSERT INTO car_wechat_reminders(car_id,user_id,app_id,template_id,send_at)
            SELECT c.id,?,?,?,GREATEST(UTC_TIMESTAMP(6),COALESCE(c.starts_at - INTERVAL 10 MINUTE,UTC_TIMESTAMP(6)))
            FROM car_sessions c WHERE c.id=?
            ON DUPLICATE KEY UPDATE state=car_wechat_reminders.state
            """).params(user,appId,choice.template().id(),id).update();
    }

    private boolean enabled(Template template) {
        return !appId.isBlank() && !secret.isBlank() && !template.id().isBlank()
            && template.titleField().matches("thing[0-9]+")
            && (template.timeField().matches("time[0-9]+|date[0-9]+") || template.full()&&template.timeField().isBlank());
    }

    private Optional<Eligible> eligible(long id,long user) {
        return db.sql("""
            SELECT c.starts_at IS NULL AS unscheduled,
              c.starts_at IS NOT NULL OR c.capacity > (
                SELECT COUNT(*) FROM car_members a WHERE a.car_id=c.id AND a.left_at IS NULL)
            FROM car_sessions c JOIN car_members m ON m.car_id=c.id
            JOIN auth_identities i ON i.user_id=m.user_id AND i.provider='wechat_mini' AND i.provider_scope=?
            WHERE c.id=? AND m.user_id=? AND m.left_at IS NULL
              AND (c.starts_at IS NULL OR c.starts_at>UTC_TIMESTAMP(6)) AND c.status IN ('recruiting','locked')
            """).params(appId,id,user).query((rs,row)->new Eligible(rs.getBoolean(1)?full:scheduled,rs.getBoolean(2)))
            .optional().filter(choice->enabled(choice.template()));
    }

    @Scheduled(fixedDelayString="${JIUGUAN_WECHAT_REMINDER_INTERVAL_MS:30000}")
    void sendDue() {
        if(enabled(scheduled)) scan(scheduled);
        if(enabled(full)) scan(full);
        if(!enabled(scheduled)&&!enabled(full)) return;
        db.sql("""
            UPDATE car_wechat_reminders r JOIN car_sessions c ON c.id=r.car_id
            SET r.state='expired' WHERE r.state='pending' AND r.send_at<=UTC_TIMESTAMP(6)
              AND (c.starts_at<=UTC_TIMESTAMP(6) OR c.status IN ('cancelled','disbanded'))
            """).update();
    }

    private void scan(Template template) {
        var due=db.sql("""
            SELECT r.car_id,r.user_id FROM car_wechat_reminders r
              JOIN car_sessions c ON c.id=r.car_id
            WHERE r.state='pending' AND r.send_at<=UTC_TIMESTAMP(6) AND c.status IN ('recruiting','locked')
              AND r.app_id=? AND r.template_id=? AND %s
            ORDER BY r.send_at LIMIT 4
            """.formatted(readyCondition(template))).params(appId,template.id())
            .query((rs,row)->new Due(rs.getLong(1),rs.getLong(2))).list();
        for(var entry:due) deliver(entry,template);
    }

    private String readyCondition(Template template) {
        return template.full()?"""
            c.starts_at IS NULL AND c.capacity <=
                (SELECT COUNT(*) FROM car_members a WHERE a.car_id=c.id AND a.left_at IS NULL)
            """:"c.starts_at>UTC_TIMESTAMP(6)";
    }

    private void deliver(Due entry,Template template) {
        if(update(entry,template,"sending","pending")==0) return;
        String outcome="failed";
        try {
            var recipient=db.sql("""
                SELECT i.provider_subject,c.title,COALESCE(c.starts_at,
                    (SELECT MAX(a.joined_at) FROM car_members a WHERE a.car_id=c.id AND a.left_at IS NULL))
                FROM car_sessions c JOIN car_members m ON m.car_id=c.id AND m.left_at IS NULL
                  JOIN app_users u ON u.id=m.user_id AND u.status='active'
                  JOIN auth_identities i ON i.user_id=u.id AND i.provider='wechat_mini' AND i.provider_scope=?
                WHERE c.id=? AND u.id=? AND c.status IN ('recruiting','locked') AND %s
                """.formatted(readyCondition(template))).params(appId,entry.car(),entry.user()).query((rs,row)->new Delivery(
                    rs.getString(1),rs.getString(2),rs.getObject(3,LocalDateTime.class).toInstant(ZoneOffset.UTC))).optional();
            if(recipient.isEmpty()) outcome=stillAwaitingFull(entry,template)?"pending":"expired";
            else if(send(entry.car(),recipient.get(),template)) outcome="sent";
        } catch(RuntimeException ignored) {
            // Ambiguous network failures stay terminal so the same opt-in cannot send twice.
        } finally {
            update(entry,template,outcome,"sending");
        }
    }

    private boolean stillAwaitingFull(Due entry,Template template) {
        return template.full() && eligible(entry.car(),entry.user()).filter(Eligible::hasRoom).isPresent();
    }

    private int update(Due entry,Template template,String next,String previous) {
        return db.sql("""
            UPDATE car_wechat_reminders SET state=? WHERE car_id=? AND user_id=? AND app_id=? AND template_id=? AND state=?
            """).params(next,entry.car(),entry.user(),appId,template.id(),previous).update();
    }

    private boolean send(long car,Delivery delivery,Template template) {
        String clean=delivery.title().strip();
        int length=clean.codePointCount(0,clean.length());
        String title=clean.substring(0,clean.offsetByCodePoints(0,Math.min(20,length)));
        var data=new HashMap<String,Map<String,String>>();
        data.put(template.titleField(),Map.of("value",title));
        if(!template.timeField().isBlank()) data.put(template.timeField(),Map.of("value",BEIJING.format(delivery.time())));
        String body=wechat.post().uri(builder->builder.path("/cgi-bin/message/subscribe/send")
            .queryParam("access_token","{token}").build(token()))
            .body(Map.of("touser",delivery.openId(),"template_id",template.id(),"page","pages/detail/index?type=cars&id="+car,
                "data",data)).retrieve().body(String.class);
        return json.readTree(body).path("errcode").asInt(-1)==0;
    }

    private synchronized String token() {
        if(Instant.now().isBefore(tokenExpires)) return accessToken;
        String body=wechat.post().uri("/cgi-bin/stable_token")
            .body(Map.of("grant_type","client_credential","appid",appId,"secret",secret))
            .retrieve().body(String.class);
        JsonNode response=json.readTree(body);
        accessToken=response.path("access_token").asString("");
        if(accessToken.isBlank()) throw new IllegalStateException("WeChat access token unavailable");
        tokenExpires=Instant.now().plusSeconds(Math.max(1,response.path("expires_in").asInt(7200)-120));
        return accessToken;
    }
}
