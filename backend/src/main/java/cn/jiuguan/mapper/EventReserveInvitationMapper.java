package cn.jiuguan.mapper;

import cn.jiuguan.entity.EventReserveInvitation;
import cn.jiuguan.mapper.model.EventReserveInvitationRow;
import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import java.util.List;
import org.apache.ibatis.annotations.Param;

/** 替补邀请。同一赛事同一玩家只有一行，重新邀请走 UPSERT 刷新邀请人和时间。 */
public interface EventReserveInvitationMapper extends BaseMapper<EventReserveInvitation> {

    int upsert(@Param("eventId") long eventId, @Param("userId") long userId, @Param("invitedBy") long invitedBy);

    boolean existsPending(@Param("eventId") long eventId, @Param("userId") long userId);

    String selectStatus(@Param("eventId") long eventId, @Param("userId") long userId);

    int updateStatus(@Param("eventId") long eventId, @Param("userId") long userId, @Param("status") String status);

    List<EventReserveInvitationRow> selectMine(@Param("userId") long userId);
}
