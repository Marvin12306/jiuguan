package cn.jiuguan.mapper;

import cn.jiuguan.dto.EventRewardPayout;
import cn.jiuguan.mapper.model.EventRewardEventRow;
import java.util.List;
import org.apache.ibatis.annotations.Param;

/**
 * 奖励发放记录。表上有 current_prize_item_id 生成列上的唯一索引，
 * 保证一项奖励最多对应一条未作废的发放记录。
 */
public interface EventRewardRecordMapper {

    /** 发放记录，note 对非主办方隐藏（Service 里按权限置空）。 */
    List<EventRewardPayout> selectByEvent(@Param("eventId") long eventId);

    /** 赛事在奖励模块视角下的状态；查不到返回 null。 */
    EventRewardEventRow selectEvent(@Param("eventId") long eventId, @Param("lock") boolean lock);

    /** 奖池余额，来自 event_prize_balances 视图。 */
    long selectPool(@Param("eventId") long eventId);

    String selectStatus(@Param("eventId") long eventId, @Param("payout") long payout);

    int updateStatus(@Param("eventId") long eventId,
                     @Param("payout") long payout,
                     @Param("status") String status,
                     @Param("note") String note,
                     @Param("actor") long actor);

    /** 赛事开赛时自动锁定方案：只在已开赛且还没锁时生效。 */
    int lockAtStart(@Param("eventId") long eventId);

    /** 成绩公示后按方案项和最终名次生成发放记录。 */
    int createPayouts(@Param("eventId") long eventId);
}
