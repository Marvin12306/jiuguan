package cn.jiuguan.mapper;

import cn.jiuguan.entity.WebReminder;
import cn.jiuguan.mapper.model.WebReminderRow;
import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import java.util.List;
import org.apache.ibatis.annotations.Param;

/**
 * 站内提醒收件箱。已读标记走 {@link BaseMapper}，两条「扫描并入库」的语句是
 * INSERT ... SELECT，走 XML。
 */
public interface WebReminderMapper extends BaseMapper<WebReminder> {

    /** 满员车队提醒：15 分钟内刚满员的车队，给每个在车成员各写一条。 */
    int insertFullCarReminders();

    /** 开赛提醒：已开赛 15 分钟内、状态为已抽签或进行中的赛事，给已确认报名的选手各写一条。 */
    int insertEventReminders();

    /**
     * 收件箱分页。recent 为真时只取 15 分钟内的未读消息，此时 unreadOnly 不再叠加。
     */
    List<WebReminderRow> selectInbox(@Param("userId") long userId,
                                     @Param("recent") boolean recent,
                                     @Param("unreadOnly") boolean unreadOnly,
                                     @Param("limit") int limit,
                                     @Param("offset") long offset);

    long countUnread(@Param("userId") long userId);
}
