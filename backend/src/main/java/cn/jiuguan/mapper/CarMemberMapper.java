package cn.jiuguan.mapper;

import cn.jiuguan.entity.CarMember;
import cn.jiuguan.mapper.model.CarMemberRow;
import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import java.util.List;
import org.apache.ibatis.annotations.Param;

/** 车队成员。active_user_id 是生成列，存在性判断都走它，好让唯一索引生效。 */
public interface CarMemberMapper extends BaseMapper<CarMember> {

    List<CarMemberRow> selectActiveMembers(@Param("carId") long carId);

    long countActive(@Param("carId") long carId);

    boolean existsActive(@Param("carId") long carId, @Param("userId") long userId);

    /** 在车成员的用户 ID，按 ID 升序，保证加锁顺序稳定。 */
    List<Long> selectActiveUserIds(@Param("carId") long carId);

    Long selectActiveMembershipId(@Param("carId") long carId, @Param("userId") long userId);

    Long selectSuccessor(@Param("carId") long carId);

    /** 下车或被移除；只影响仍在车的记录，返回影响行数。 */
    int leave(@Param("carId") long carId,
              @Param("userId") long userId,
              @Param("membershipId") long membershipId,
              @Param("removalKind") String removalKind,
              @Param("removedBy") long removedBy);

    /** 本局确认后，把登记过「本局后下车」的成员真正移出车队。 */
    int applyRoundDepartures(@Param("roundId") long roundId);
}
