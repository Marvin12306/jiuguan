package cn.jiuguan;

import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.time.Instant;
import java.util.List;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import cn.jiuguan.service.AccountService;

@RestController
@ConditionalOnProperty(name="jiuguan.surface", havingValue="player", matchIfMissing=true)
class WebReminders {
    private final AccountService accounts;
    private final JdbcClient db;

    WebReminders(AccountService accounts, JdbcClient db) {
        this.accounts = accounts;
        this.db = db;
    }

    record Reminder(String messageId, String kind, String id, String title, Instant occurrence, boolean read) {}
    record Inbox(List<Reminder> messages, long unread, boolean hasNext) {}

    private static final int PAGE_SIZE = 20;

    @Scheduled(fixedDelayString="${jiuguan.web-reminders.scan-ms:5000}")
    void recordReminders() {
        db.sql("""
            INSERT INTO web_reminder_inbox(user_id,kind,target_id,title,occurred_at)
            SELECT m.user_id,'cars',c.id,c.title,full_car.occurred_at
            FROM (
                SELECT c.id, MAX(m.joined_at) AS occurred_at
                FROM car_sessions c JOIN car_members m ON m.car_id=c.id AND m.left_at IS NULL
                WHERE c.status IN ('recruiting','locked')
                GROUP BY c.id,c.capacity
                HAVING COUNT(*)>=c.capacity AND occurred_at>=UTC_TIMESTAMP(6)-INTERVAL 15 MINUTE
            ) full_car JOIN car_sessions c ON c.id=full_car.id
            JOIN car_members m ON m.car_id=c.id AND m.left_at IS NULL
            WHERE NOT EXISTS (SELECT 1 FROM web_reminder_inbox queued
                WHERE queued.user_id=m.user_id AND queued.kind='cars' AND queued.target_id=c.id
                  AND queued.occurred_at=full_car.occurred_at)
            ON DUPLICATE KEY UPDATE read_at=web_reminder_inbox.read_at
            """).update();
        db.sql("""
            INSERT INTO web_reminder_inbox(user_id,kind,target_id,title,occurred_at)
            SELECT r.user_id,'events',e.id,e.title,e.starts_at
            FROM events e JOIN event_registrations r ON r.event_id=e.id AND r.status='confirmed'
            WHERE e.status IN ('drawn','running')
              AND e.starts_at BETWEEN UTC_TIMESTAMP(6)-INTERVAL 15 MINUTE AND UTC_TIMESTAMP(6)
              AND NOT EXISTS (SELECT 1 FROM web_reminder_inbox queued
                  WHERE queued.user_id=r.user_id AND queued.kind='events' AND queued.target_id=e.id
                    AND queued.occurred_at=e.starts_at)
            ON DUPLICATE KEY UPDATE read_at=web_reminder_inbox.read_at
            """).update();
    }

    @GetMapping("/api/v1/me/web-reminders")
    Inbox reminders(@RequestParam(defaultValue="false") boolean recent,
                    @RequestParam(defaultValue="false") boolean unreadOnly,
                    @RequestParam(defaultValue="1") int page,
                    @RequestHeader(value="Authorization",required=false) String auth) {
        long player = accounts.requirePlayer(auth).id();
        if (page<1) throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"消息页码无效");
        String filter=recent ? " AND read_at IS NULL AND occurred_at>=UTC_TIMESTAMP(6)-INTERVAL 15 MINUTE"
            : unreadOnly ? " AND read_at IS NULL" : "";
        int limit=recent ? 100 : PAGE_SIZE+1;
        long offset=recent ? 0 : (page-1L)*PAGE_SIZE;
        var messages = db.sql("""
            SELECT id,kind,target_id,title,occurred_at,read_at IS NOT NULL
            FROM web_reminder_inbox WHERE user_id=?
            """+filter+" ORDER BY occurred_at DESC,id DESC LIMIT ? OFFSET ?")
            .params(player,limit,offset).query((rs,row) -> new Reminder(rs.getString(1),rs.getString(2),
                rs.getString(3),rs.getString(4),rs.getObject(5,LocalDateTime.class).toInstant(ZoneOffset.UTC),
                rs.getBoolean(6))).list();
        long unread = db.sql("SELECT COUNT(*) FROM web_reminder_inbox WHERE user_id=? AND read_at IS NULL")
            .param(player).query(Long.class).single();
        return new Inbox(recent ? messages : messages.stream().limit(PAGE_SIZE).toList(),
            unread,!recent && messages.size()>PAGE_SIZE);
    }

    @PutMapping("/api/v1/me/web-reminders/{id}/read")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void markRead(@PathVariable long id,@RequestHeader(value="Authorization",required=false) String auth) {
        long player = accounts.requirePlayer(auth).id();
        db.sql("UPDATE web_reminder_inbox SET read_at=UTC_TIMESTAMP(6) WHERE user_id=? AND id=? AND read_at IS NULL")
            .params(player,id).update();
    }

    @PutMapping("/api/v1/me/web-reminders/read")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void markAllRead(@RequestHeader(value="Authorization",required=false) String auth) {
        long player = accounts.requirePlayer(auth).id();
        db.sql("UPDATE web_reminder_inbox SET read_at=UTC_TIMESTAMP(6) WHERE user_id=? AND read_at IS NULL")
            .param(player).update();
    }
}
