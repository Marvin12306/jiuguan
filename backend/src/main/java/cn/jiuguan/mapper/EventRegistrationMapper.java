package cn.jiuguan.mapper;

import cn.jiuguan.entity.EventRegistration;
import cn.jiuguan.mapper.model.EventRegistrantRow;
import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import java.util.List;
import org.apache.ibatis.annotations.Param;

/** 赛事报名。同一赛事同一玩家只有一行，弃权后重新报名走 UPSERT。 */
public interface EventRegistrationMapper extends BaseMapper<EventRegistration> {

    @org.apache.ibatis.annotations.Select("""
        SELECT r.event_id AS eventId, r.status
        FROM event_registrations r JOIN events e ON e.id = r.event_id
        WHERE r.user_id = #{userId} AND r.status IN ('confirmed','waitlisted')
          AND e.status NOT IN ('cancelled','results_public','completed')
        """)
    List<EventRegistration> selectForLobby(@Param("userId") long userId);

    @org.apache.ibatis.annotations.Select("""
        SELECT CONCAT_WS(':', r.id, r.user_id, r.status, r.applied_at, COALESCE(r.team_id, 0),
            COALESCE((SELECT MAX(s.id) FROM event_stages s WHERE s.event_id = r.event_id), 0),
            e.status, e.signup_closes_at, e.starts_at, e.signup_closes_at <= UTC_TIMESTAMP(6), e.starts_at <= UTC_TIMESTAMP(6))
        FROM event_registrations r JOIN events e ON e.id = r.event_id
        WHERE r.event_id = #{eventId} AND r.user_id = #{userId}
        """)
    String withdrawalState(@Param("eventId") long eventId, @Param("userId") long userId);

    String selectStatus(@Param("eventId") long eventId, @Param("userId") long userId);

    /** 随机分队时把报名挂到新建的战队上。 */
    int assignTeam(@Param("registration") long registration, @Param("teamId") long teamId);

    int countConfirmed(@Param("eventId") long eventId);

    List<EventRegistrantRow> selectRegistrants(@Param("eventId") long eventId);

    /** 报名或从候补/弃权状态恢复；confirmed 时写确认时间。 */
    int upsert(@Param("eventId") long eventId,
               @Param("userId") long userId,
               @Param("status") String status,
               @Param("teamId") Long teamId);

    /** 赛前自行报名、管理方直接添加、选手接受邀请均以同样的顺序进入候补名单。 */
    int upsertWaitlisted(@Param("eventId") long eventId, @Param("userId") long userId);

    int withdraw(@Param("eventId") long eventId, @Param("userId") long userId);

    Long selectTeamId(@Param("eventId") long eventId, @Param("userId") long userId);

    /** 按报名先后把第一位有效候补转正，自由组队时继承空出的战队席位。 */
    int promoteNextWaitlisted(@Param("eventId") long eventId, @Param("teamId") Long teamId);
}
