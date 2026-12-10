package cn.jiuguan.service;

import cn.jiuguan.common.Problems;
import cn.jiuguan.dto.WebReminderInbox;
import cn.jiuguan.dto.WebReminderMessage;
import cn.jiuguan.entity.WebReminder;
import cn.jiuguan.mapper.WebReminderMapper;
import cn.jiuguan.mapper.model.WebReminderRow;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import java.time.ZoneOffset;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 站内提醒：满员提醒和开赛提醒的入库，以及玩家收件箱的读取与已读标记。
 *
 * <p>入库由定时任务驱动，两条 INSERT ... SELECT 都靠唯一键幂等，重复扫描不会产生重复消息。
 */
@Service
public class WebReminderService {
    private static final int PAGE_SIZE = 20;

    private final WebReminderMapper reminders;
    private final AccountService accounts;

    public WebReminderService(WebReminderMapper reminders, AccountService accounts) {
        this.reminders = reminders;
        this.accounts = accounts;
    }

    /** 扫描并写入新的提醒。 */
    public void recordReminders() {
        reminders.insertFullCarReminders();
        reminders.insertEventReminders();
    }

    @Transactional(readOnly = true)
    public WebReminderInbox inbox(boolean recent, boolean unreadOnly, int page, String authorization) {
        long player = accounts.requirePlayer(authorization).id();
        if (page < 1) throw Problems.of(HttpStatus.BAD_REQUEST, "消息页码无效");
        int limit = recent ? 100 : PAGE_SIZE + 1;
        long offset = recent ? 0 : (page - 1L) * PAGE_SIZE;
        List<WebReminderMessage> messages = reminders
            .selectInbox(player, recent, unreadOnly, limit, offset).stream()
            .map(WebReminderService::toMessage)
            .toList();
        long unread = reminders.countUnread(player);
        // 多取一条只是为了判断还有没有下一页，展示时仍按页大小截断。
        return new WebReminderInbox(recent ? messages : messages.stream().limit(PAGE_SIZE).toList(),
            unread, !recent && messages.size() > PAGE_SIZE);
    }

    @Transactional
    public void markRead(long id, String authorization) {
        long player = accounts.requirePlayer(authorization).id();
        reminders.update(null, new LambdaUpdateWrapper<WebReminder>()
            .eq(WebReminder::getUserId, player)
            .eq(WebReminder::getId, id)
            .isNull(WebReminder::getReadAt)
            .setSql("read_at = UTC_TIMESTAMP(6)"));
    }

    @Transactional
    public void markAllRead(String authorization) {
        long player = accounts.requirePlayer(authorization).id();
        reminders.update(null, new LambdaUpdateWrapper<WebReminder>()
            .eq(WebReminder::getUserId, player)
            .isNull(WebReminder::getReadAt)
            .setSql("read_at = UTC_TIMESTAMP(6)"));
    }

    private static WebReminderMessage toMessage(WebReminderRow row) {
        return new WebReminderMessage(row.id(), row.kind(), row.targetId(), row.title(),
            row.occurredAt().toInstant(ZoneOffset.UTC), Boolean.TRUE.equals(row.read()));
    }
}
