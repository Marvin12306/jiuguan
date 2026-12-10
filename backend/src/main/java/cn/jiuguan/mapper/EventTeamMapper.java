package cn.jiuguan.mapper;

import cn.jiuguan.entity.EventTeamEntity;
import cn.jiuguan.mapper.model.EventTeamMemberRow;
import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import java.util.List;
import org.apache.ibatis.annotations.Param;

/** 战队。表上有 (event_id, name) 唯一约束，队名不区分大小写判重。 */
public interface EventTeamMapper extends BaseMapper<EventTeamEntity> {

    /**
     * 战队的已确认队员行，一队多行。Service 里按队 ID 分组，
     * 没有队员的战队也要出现（LEFT JOIN）。
     */
    List<EventTeamMemberRow> selectMembers(@Param("eventId") long eventId);

    /** 报名时加入已有战队：战队必须属于本赛事，且已确认人数未满。查不到返回 null。 */
    Long selectJoinable(@Param("eventId") long eventId,
                        @Param("teamId") long teamId,
                        @Param("size") int size);

    long countByEvent(@Param("eventId") long eventId);

    /** 队名是否已被占用，比较时转小写。 */
    boolean existsName(@Param("eventId") long eventId, @Param("name") String name);

    /** 清掉没有任何报名的空战队。 */
    int deleteEmpty(@Param("eventId") long eventId);
}
