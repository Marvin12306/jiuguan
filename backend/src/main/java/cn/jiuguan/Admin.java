package cn.jiuguan;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.*;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import cn.jiuguan.dto.CarDetail;
import cn.jiuguan.dto.CarHistoryView;
import cn.jiuguan.dto.EventDetail;
import cn.jiuguan.dto.EventScoreReport;
import cn.jiuguan.dto.EventScoreResult;
import cn.jiuguan.dto.EventScoreboard;
import cn.jiuguan.dto.EventSeatReplacement;
import cn.jiuguan.dto.EventEditRequest;
import cn.jiuguan.dto.EventReserveInviteRequest;
import cn.jiuguan.service.CarService;
import cn.jiuguan.service.EventScoreService;
import cn.jiuguan.service.EventService;

@RestController
@RequestMapping("/api/v1/admin")
class Admin {
    private static final int PAGE_SIZE = 20;
    private final Accounts accounts;
    private final JdbcClient db;

    private final CarService cars;
    private final EventService events;
    private final EventScoreService scores;

    Admin(Accounts accounts, JdbcClient db, CarService cars, EventService events, EventScoreService scores) {
        this.accounts = accounts;
        this.db = db;
        this.cars = cars;
        this.events = events;
        this.scores = scores;
    }

    record Overview(long players, long activeCars, long activeEvents, long openCases, long blockedEvents) {}
    record Entry(String id, String name, String relatedName, String status, Instant createdAt, String username,
                 boolean webPassword, boolean wechatBound) {}
    record Directory(List<Entry> entries, boolean hasNext) {}

    @GetMapping("/overview")
    Overview overview(@RequestHeader(value="Authorization", required=false) String auth) {
        accounts.requireAdministrator(auth);
        return db.sql("""
            SELECT (SELECT COUNT(*) FROM app_users),
                   (SELECT COUNT(*) FROM car_sessions WHERE status IN ('recruiting','locked')),
                   (SELECT COUNT(*) FROM events WHERE status IN ('registration_open','draw_pending','draw_blocked','drawn','running')),
                   (SELECT COUNT(*) FROM moderation_cases WHERE status IN ('pending','investigating')
                     AND (car_id IS NOT NULL OR event_id IS NOT NULL) AND kind IN ('content_report','result_appeal')),
                   (SELECT COUNT(*) FROM events WHERE status='draw_blocked')
            """).query((rs,row)->new Overview(rs.getLong(1),rs.getLong(2),rs.getLong(3),rs.getLong(4),rs.getLong(5))).single();
    }

    record CarRecord(CarDetail detail, List<CarHistoryView> history) {}
    record EventRecord(EventDetail detail, List<EventScoreResult> results, EventScoreboard scoreboard) {}

    @GetMapping("/cars/{id}")
    CarRecord car(@PathVariable long id, @RequestHeader(value="Authorization", required=false) String auth) {
        accounts.requireAdministrator(auth);
        return new CarRecord(cars.detail(id,null),cars.history(id));
    }

    @GetMapping("/events/{id}")
    EventRecord event(@PathVariable long id, @RequestHeader(value="Authorization", required=false) String auth) {
        accounts.requireAdministrator(auth);
        var board=scores.view(id,auth);
        return new EventRecord(events.detail(id,null),board.results(),board);
    }

    @PutMapping("/events/{id}/scores/desks/{desk}/games/{number}/seats/{seat}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void reportEventRank(@PathVariable long id,@PathVariable long desk,@PathVariable int number,
                         @PathVariable long seat,@RequestBody @Valid EventScoreReport input,
                         @RequestHeader(value="Authorization",required=false) String auth) {
        accounts.requireAdministrator(auth);
        scores.report(id,desk,number,seat,input,auth);
    }

    @DeleteMapping("/events/{id}/scores/desks/{desk}/games/{number}/seats/{seat}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void clearEventRank(@PathVariable long id,@PathVariable long desk,@PathVariable int number,
                        @PathVariable long seat,@RequestParam int rank,
                        @RequestHeader(value="Authorization",required=false) String auth) {
        accounts.requireAdministrator(auth);
        scores.clearRank(id,desk,number,seat,rank,auth);
    }

    @PostMapping("/events/{id}/scores/desks/{desk}/games/{number}/confirm")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void confirmEventGame(@PathVariable long id,@PathVariable long desk,@PathVariable int number,
                          @RequestHeader(value="Authorization",required=false) String auth) {
        accounts.requireAdministrator(auth);
        scores.confirm(id,desk,number,auth);
    }

    @PostMapping("/events/{id}/scores/desks/{desk}/seats/{seat}/replace")
    EventSeatReplacement replaceEventSeat(@PathVariable long id,@PathVariable long desk,
                                             @PathVariable long seat,
                                             @RequestHeader(value="Authorization",required=false) String auth) {
        accounts.requireAdministrator(auth);
        return scores.replaceAbsent(id,desk,seat,auth);
    }

    record PlayerRecord(String id,String displayName,String gameId,String status,boolean administrator,
                        String username,boolean webPassword,boolean wechatBound,Instant createdAt) {}
    record StatusChange(@NotBlank @Pattern(regexp="active|restricted") String status,
                        @NotBlank @Size(max=500) String reason) {}
    record Reason(@NotBlank @Size(max=500) String reason) {}

    @GetMapping("/players/{id}")
    PlayerRecord player(@PathVariable long id, @RequestHeader(value="Authorization", required=false) String auth) {
        accounts.requireAdministrator(auth);
        return player(id,false);
    }

    @PutMapping("/players/{id}/status")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    void setPlayerStatus(@PathVariable long id, @RequestBody @Valid StatusChange change,
                         @RequestHeader(value="Authorization", required=false) String auth) {
        long actor=accounts.requireAdministrator(auth).id();
        var player=player(id,true);
        if (player.administrator() || "closed".equals(player.status()))
            throw new ResponseStatusException(HttpStatus.CONFLICT,"管理员或已关闭账号不能通过此操作变更状态");
        if (player.status().equals(change.status())) return;
        db.sql("UPDATE app_users SET status=? WHERE id=?").params(change.status(),id).update();
        if ("restricted".equals(change.status()))
            db.sql("DELETE FROM user_sessions WHERE user_id=?").param(id).update();
        db.sql("""
            INSERT INTO audit_events(actor_id,action,object_type,object_key,reason,before_data,after_data)
            VALUES (?,'player.status_updated','player',?,?,JSON_OBJECT('status',?),JSON_OBJECT('status',?))
            """).params(actor,Long.toString(id),change.reason().strip(),player.status(),change.status()).update();
    }

    record Permissions(@NotNull Boolean administrator,
                       @NotBlank @Size(max=500) String reason) {}

    @PutMapping("/players/{id}/permissions")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    void setPermissions(@PathVariable long id,@RequestBody @Valid Permissions input,
                        @RequestHeader(value="Authorization",required=false) String auth) {
        long actor=accounts.requireAdministrator(auth).id();
        db.sql("SELECT id FROM app_users WHERE id IN (?,?) ORDER BY id FOR UPDATE")
            .params(actor,id).query(Long.class).list();
        var operator=player(actor,true);
        if (!operator.administrator()||!"active".equals(operator.status()))
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,"仅平台管理员可操作");
        var target=player(id,true);
        if (!"active".equals(target.status()))
            throw new ResponseStatusException(HttpStatus.CONFLICT,"仅可设置正常账号的权限");
        if (id==actor&&!input.administrator())
            throw new ResponseStatusException(HttpStatus.CONFLICT,"不能撤销自己的管理员权限");
        if (input.administrator()&&!target.administrator()&&(!target.webPassword()
                || target.username()==null&&target.gameId()==null))
            throw new ResponseStatusException(HttpStatus.CONFLICT,"授予管理员权限前，账号须具备网页登录方式");
        if (target.administrator()==input.administrator()) return;
        db.sql("UPDATE app_users SET is_platform_admin=? WHERE id=?")
            .params(input.administrator(),id).update();
        if (!input.administrator()) db.sql("DELETE FROM user_sessions WHERE user_id=? AND surface='admin'").param(id).update();
        db.sql("""
            INSERT INTO audit_events(actor_id,action,object_type,object_key,reason,before_data,after_data)
            VALUES (?,'player.permissions_updated','player',?,?,JSON_OBJECT('administrator',?),JSON_OBJECT('administrator',?))
            """).params(actor,Long.toString(id),input.reason().strip(),target.administrator(),input.administrator()).update();
    }

    record ResetPassword(@NotBlank @Size(min=10,max=72) String newPassword,
                         @NotBlank @Size(max=500) String reason) {}

    @PutMapping("/players/{id}/password")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    void resetPassword(@PathVariable long id,@RequestBody @Valid ResetPassword input,
                       @RequestHeader(value="Authorization",required=false) String auth) {
        long actor=accounts.requireAdministrator(auth).id();
        var target=player(id,true);
        if(target.administrator() || "closed".equals(target.status()))
            throw new ResponseStatusException(HttpStatus.CONFLICT,"仅可重置未关闭的普通玩家账号");
        accounts.replacePassword(id,input.newPassword());
        db.sql("""
            INSERT INTO audit_events(actor_id,action,object_type,object_key,reason)
            VALUES (?,'admin.password_reset','player',?,?)
            """).params(actor,Long.toString(id),input.reason().strip()).update();
    }

    @PostMapping("/cars/{id}/cancel")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    void cancelCar(@PathVariable long id, @RequestBody @Valid Reason input,
                   @RequestHeader(value="Authorization", required=false) String auth) {
        cars.cancelForModeration(id,accounts.requireAdministrator(auth).id(),input.reason().strip());
    }

    @PostMapping("/events/{id}/cancel")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    void cancelEvent(@PathVariable long id, @RequestBody @Valid Reason input,
                     @RequestHeader(value="Authorization", required=false) String auth) {
        events.cancelForModeration(id,accounts.requireAdministrator(auth).id(),input.reason().strip());
    }

    @PutMapping("/events/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    void editEvent(@PathVariable long id, @Valid @RequestBody EventEditRequest input,
                   @RequestHeader(value="Authorization", required=false) String auth) {
        events.edit(id,input,accounts.requireAdministrator(auth).id(),true);
    }

    @PostMapping("/events/{id}/reserve-invitations")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    void inviteReserve(@PathVariable long id,@Valid @RequestBody EventReserveInviteRequest input,
                       @RequestHeader(value="Authorization",required=false) String auth) {
        events.inviteReserve(id,input,accounts.requireAdministrator(auth).id(),true);
    }

    private PlayerRecord player(long id,boolean lock) {
        return db.sql("""
            SELECT u.id,u.display_name,u.game_id,u.status,u.is_platform_admin,i.provider_subject AS username,
                   EXISTS(SELECT 1 FROM web_credentials w WHERE w.user_id=u.id),
                   EXISTS(SELECT 1 FROM auth_identities wi WHERE wi.user_id=u.id AND wi.provider='wechat_mini'),
                   u.created_at
            FROM app_users u LEFT JOIN auth_identities i
              ON i.user_id=u.id AND i.provider='web' AND i.provider_scope='local'
            WHERE u.id=?
            """+(lock?" FOR UPDATE OF u":""))
            .param(id).query((rs,row)->new PlayerRecord(rs.getString(1),rs.getString(2),rs.getString(3),rs.getString(4),
                rs.getBoolean(5),rs.getString(6),rs.getBoolean(7),rs.getBoolean(8),
                rs.getObject(9,LocalDateTime.class).toInstant(ZoneOffset.UTC)))
            .optional().orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND,"玩家不存在"));
    }

    record AuditEntry(String action,String targetType,String targetId,String targetName,String actor,
                      String reason,String beforeStatus,String afterStatus,Instant occurredAt,
                      String beforeAdministrator,String afterAdministrator,Integer tableNumber,Integer gameNumber,
                      String withdrawnPlayer,String replacementPlayer,Integer seatNumber,Integer stageNumber) {}
    record AuditPage(List<AuditEntry> entries, boolean hasNext) {}

    private static final List<String> AUDIT_ACTIONS=List.of("player.permissions_updated","player.status_updated","car.moderation_cancelled",
        "car.idle_disbanded","event.absent_removed","event.absent_replaced","event.game_confirmed","event.cancelled","event.organizer_changed","event.details_updated","event.reserve_invited","event.reserve_accepted","event.reserve_declined","moderation.case_updated","admin.password_reset",
        "admin.password_changed");

    @GetMapping("/audit")
    AuditPage audit(@RequestParam(defaultValue="") String kind,@RequestParam(defaultValue="") String action,
                    @RequestParam(defaultValue="") String q,@RequestParam(defaultValue="") String target,
                    @RequestParam(defaultValue="1") int page,
                    @RequestParam(defaultValue="20") int limit,
                    @RequestHeader(value="Authorization", required=false) String auth) {
        accounts.requireAdministrator(auth);
        if (page<1 || limit<1 || limit>PAGE_SIZE || !List.of("","player","car","event","moderation_case").contains(kind)
            || (!action.isEmpty()&&!AUDIT_ACTIONS.contains(action)) || q.length()>160
            || (!target.isEmpty() && (!target.matches("[1-9][0-9]{0,18}") || kind.isEmpty())))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"筛选条件无效");
        var entries=db.sql("""
            SELECT a.action,IF(a.action='event.game_confirmed','event',a.object_type),
                CASE IF(a.action='event.game_confirmed','event',a.object_type) WHEN 'event' THEN COALESCE(CAST(a.event_id AS CHAR),a.object_key)
                    WHEN 'car' THEN COALESCE(CAST(a.car_id AS CHAR),a.object_key) ELSE a.object_key END,
                COALESCE(player.display_name,c.title,e.title,CONCAT('编号 #',a.object_key)),u.display_name,a.reason,
                JSON_UNQUOTE(JSON_EXTRACT(a.before_data,'$.status')),
                JSON_UNQUOTE(JSON_EXTRACT(a.after_data,'$.status')),a.occurred_at,
                JSON_UNQUOTE(JSON_EXTRACT(a.before_data,'$.administrator')),
                JSON_UNQUOTE(JSON_EXTRACT(a.after_data,'$.administrator')),
                desk.table_no,g.game_no,departed.display_name,replacement.display_name,
                JSON_VALUE(a.before_data,'$.seatNumber' RETURNING UNSIGNED),stage.stage_no
            FROM audit_events a LEFT JOIN app_users u ON u.id=a.actor_id
            LEFT JOIN app_users player ON a.object_type='player' AND a.object_key=CAST(player.id AS CHAR)
            LEFT JOIN car_sessions c ON c.id=a.car_id
            LEFT JOIN events e ON e.id=a.event_id
            LEFT JOIN event_games g ON a.action='event.game_confirmed' AND a.object_key=CAST(g.id AS CHAR)
            LEFT JOIN event_tables desk ON desk.id=COALESCE(g.table_id,JSON_VALUE(a.before_data,'$.tableId' RETURNING UNSIGNED))
            LEFT JOIN event_draws draw ON draw.id=desk.draw_id
            LEFT JOIN event_stages stage ON stage.id=draw.stage_id
            LEFT JOIN event_registrations old_entry ON old_entry.event_id=a.event_id
                AND old_entry.id=JSON_VALUE(a.before_data,'$.registrationId' RETURNING UNSIGNED)
            LEFT JOIN app_users departed ON departed.id=old_entry.user_id
            LEFT JOIN event_registrations new_entry ON new_entry.event_id=a.event_id
                AND new_entry.id=JSON_VALUE(a.after_data,'$.registrationId' RETURNING UNSIGNED)
            LEFT JOIN app_users replacement ON replacement.id=new_entry.user_id
            WHERE a.action IN (:actions)
              AND (:kind='' OR a.object_type=:kind OR (:kind='event' AND a.action='event.game_confirmed'))
              AND (:action='' OR a.action=:action)
              AND (:target='' OR CASE IF(a.action='event.game_confirmed','event',a.object_type)
                WHEN 'event' THEN COALESCE(CAST(a.event_id AS CHAR),a.object_key)
                WHEN 'car' THEN COALESCE(CAST(a.car_id AS CHAR),a.object_key)
                ELSE a.object_key END=:target)
              AND (:search='' OR LOCATE(LOWER(:search),LOWER(CONCAT_WS(' ',a.object_key,
                   player.display_name,c.title,e.title,u.display_name,a.reason,departed.display_name,replacement.display_name)))>0)
            ORDER BY a.id DESC LIMIT :limit OFFSET :offset
            """).param("actions",AUDIT_ACTIONS).param("kind",kind).param("action",action).param("target",target).param("search",q.strip())
            .param("limit",limit+1).param("offset",(page-1L)*limit).query((rs,row)->new AuditEntry(rs.getString(1),
                rs.getString(2),rs.getString(3),rs.getString(4),rs.getString(5),rs.getString(6),rs.getString(7),
                rs.getString(8),rs.getObject(9,LocalDateTime.class).toInstant(ZoneOffset.UTC),
                rs.getString(10),rs.getString(11),rs.getObject(12,Integer.class),rs.getObject(13,Integer.class),
                rs.getString(14),rs.getString(15),rs.getObject(16,Integer.class),rs.getObject(17,Integer.class))).list();
        return new AuditPage(entries.stream().limit(limit).toList(),entries.size()>limit);
    }

    @GetMapping("/directory/{resource}")
    Directory directory(@PathVariable String resource, @RequestParam(defaultValue="") String q,
                        @RequestParam(defaultValue="1") int page,
                        @RequestParam(defaultValue="") String status,
                        @RequestParam(defaultValue="") String login,
                        @RequestHeader(value="Authorization", required=false) String auth) {
        accounts.requireAdministrator(auth);
        if (page < 1 || q.length() > 160 || !List.of("","web","wechat","wechat_only").contains(login)
                || (!login.isEmpty()&&!resource.equals("players")))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "查询参数无效");
        String source = switch (resource) {
            case "players" -> """
                SELECT u.id,u.display_name AS name,u.game_id AS related_name,u.status,u.created_at,
                       i.provider_subject AS username,
                       EXISTS(SELECT 1 FROM web_credentials w WHERE w.user_id=u.id) AS web_password,
                       EXISTS(SELECT 1 FROM auth_identities wi WHERE wi.user_id=u.id AND wi.provider='wechat_mini') AS wechat_bound
                FROM app_users u LEFT JOIN auth_identities i
                  ON i.user_id=u.id AND i.provider='web' AND i.provider_scope='local'
                """;
            case "cars" -> """
                SELECT c.id,c.title AS name,u.display_name AS related_name,c.status,c.created_at,NULL AS username,FALSE AS web_password,FALSE AS wechat_bound
                FROM car_sessions c JOIN app_users u ON u.id=c.captain_id
                """;
            case "events" -> """
                SELECT e.id,e.title AS name,u.display_name AS related_name,e.status,e.created_at,NULL AS username,FALSE AS web_password,FALSE AS wechat_bound
                FROM events e JOIN app_users u ON u.id=e.organizer_id
                """;
            default -> throw new ResponseStatusException(HttpStatus.NOT_FOUND, "管理目录不存在");
        };
        var statuses=switch(resource) {
            case "players" -> List.of("active","restricted","closed");
            case "cars" -> List.of("recruiting","locked","disbanded","cancelled");
            default -> List.of("draft","registration_open","draw_pending","draw_blocked","drawn","running",
                "results_public","completed","cancelled");
        };
        if (!status.isEmpty()&&!statuses.contains(status))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"状态筛选无效");
        String search = q.strip();
        var entries = db.sql("""
            SELECT id,name,related_name,status,created_at,username,web_password,wechat_bound FROM (%s) records
            WHERE (:status='' OR status=:status)
              AND (:search='' OR LOCATE(LOWER(:search),LOWER(name))>0
                OR LOCATE(LOWER(:search),LOWER(related_name))>0
                OR LOCATE(LOWER(:search),LOWER(username))>0 OR CAST(id AS CHAR)=:search)
              AND (:login='' OR (:login='web' AND web_password) OR (:login='wechat' AND wechat_bound)
                OR (:login='wechat_only' AND wechat_bound AND NOT web_password))
            ORDER BY id DESC LIMIT :limit OFFSET :offset
            """.formatted(source)).param("status",status).param("search",search).param("login",login)
            .param("limit",PAGE_SIZE+1).param("offset",(page-1L)*PAGE_SIZE)
            .query((rs,row)->new Entry(rs.getString(1),rs.getString(2),rs.getString(3),rs.getString(4),
                rs.getObject(5,LocalDateTime.class).toInstant(ZoneOffset.UTC),rs.getString(6),rs.getBoolean(7),rs.getBoolean(8))).list();
        return new Directory(entries.stream().limit(PAGE_SIZE).toList(),entries.size()>PAGE_SIZE);
    }
}
