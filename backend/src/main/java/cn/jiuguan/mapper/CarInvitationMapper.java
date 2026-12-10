package cn.jiuguan.mapper;

import cn.jiuguan.entity.CarInvitation;
import cn.jiuguan.mapper.model.CarInvitationRow;
import cn.jiuguan.mapper.model.PendingInvitation;
import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import java.util.List;
import org.apache.ibatis.annotations.Param;

/** 车队邀请。pending_invitee_id 生成列上的唯一索引保证同一车队对同一人只有一条待处理邀请。 */
public interface CarInvitationMapper extends BaseMapper<CarInvitation> {

    List<CarInvitationRow> selectByInvitee(@Param("inviteeId") long inviteeId);

    List<CarInvitationRow> selectByCar(@Param("carId") long carId);

    PendingInvitation selectPending(@Param("id") long id);

    /** 加锁后重读状态，避免用读锁前的旧状态做判断。 */
    String selectStatus(@Param("id") long id);

    boolean existsPending(@Param("carId") long carId, @Param("inviteeId") long inviteeId);

    /** 上车时把该玩家在本车队的待处理邀请一并置为已接受。 */
    int acceptPending(@Param("carId") long carId, @Param("inviteeId") long inviteeId);

    int resolve(@Param("id") long id, @Param("status") String status);

    /** 车队结束时让所有待处理邀请失效。 */
    int expirePending(@Param("carId") long carId);
}
