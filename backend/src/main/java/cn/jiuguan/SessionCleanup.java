package cn.jiuguan;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * 清理已过期的会话行。会话只在登出、改密码、封号时才会被删，过期行原本会一直堆积。
 *
 * <p>只在玩家端进程里跑（管理端没有开启定时任务），但删除条件不区分 surface，
 * 所以管理端的过期会话也会一并清掉。user_sessions(expires_at) 上已有索引。
 */
@Component
@ConditionalOnProperty(name = "jiuguan.surface", havingValue = "player", matchIfMissing = true)
class SessionCleanup {
    private static final int BATCH = 5000;
    private final JdbcClient db;

    SessionCleanup(JdbcClient db) {
        this.db = db;
    }

    @Scheduled(fixedDelayString = "${jiuguan.session-cleanup.interval-ms:600000}",
               initialDelayString = "${jiuguan.session-cleanup.interval-ms:600000}")
    void purgeExpired() {
        for (int removed = BATCH; removed == BATCH; ) {
            removed = db.sql("DELETE FROM user_sessions WHERE expires_at<=UTC_TIMESTAMP(6) LIMIT " + BATCH).update();
        }
    }
}
