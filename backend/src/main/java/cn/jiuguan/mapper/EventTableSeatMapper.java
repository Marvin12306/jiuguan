package cn.jiuguan.mapper;

import cn.jiuguan.mapper.model.EventCandidateRow;
import cn.jiuguan.mapper.model.EventRawSeatRow;
import cn.jiuguan.mapper.model.EventSeatAssignmentRow;
import cn.jiuguan.mapper.model.EventVacantSeatRow;
import java.util.List;
import org.apache.ibatis.annotations.Param;

/** 桌位与弃权补位。补位要同时动座位、抽签名单、报名状态和桌容量。 */
public interface EventTableSeatMapper {

    List<EventRawSeatRow> selectSeats(@Param("desks") List<Long> desks);

    /** 我在座的那些桌。 */
    List<Long> selectDesksWithPlayer(@Param("desks") List<Long> desks, @Param("actor") long actor);

    Long selectSeatPlayer(@Param("seat") long seat, @Param("desk") long desk);

    /** 选手是不是本桌队长（当前在座选手中座位号最小的那位）。 */
    boolean isCaptain(@Param("desk") long desk, @Param("eventId") long eventId, @Param("actor") long actor);

    EventVacantSeatRow selectActiveSeat(@Param("seat") long seat, @Param("desk") long desk);

    /** 上一轮全部符合条件的淘汰选手。调用方持有赛事行锁。 */
    List<EventCandidateRow> selectEliminatedCandidates(@Param("stage") long stage, @Param("draw") long draw);

    /** 晋级轮按顺序取管理方直接添加或已接受邀请的候补，行锁避免重复补位。 */
    EventCandidateRow selectInvitedCandidate(long eventId);

    boolean hasWaitlistedCandidate(@Param("eventId") long eventId);
    EventCandidateRow selectWaitlistedCandidate(@Param("eventId") long eventId);

    /** 个人赛且缩减后仍够 2 人、晋级名额仍有余量时，允许只移除不补位。 */
    boolean canVacateWithoutCandidate(@Param("desk") long desk, @Param("eventId") long eventId);

    EventSeatAssignmentRow selectCurrentAssignment(@Param("eventId") long eventId, @Param("userId") long userId);

    int vacate(@Param("seat") long seat);

    int removeRegistration(@Param("registration") long registration);

    int shrinkTable(@Param("desk") long desk);

    /** 候补转正并继承被替换者的战队。 */
    int confirmCandidate(@Param("absent") long absent, @Param("candidate") long candidate);

    int insertDrawEntry(@Param("draw") long draw,
                        @Param("eventId") long eventId,
                        @Param("registration") long registration,
                        @Param("gameId") String gameId);

    int insertSeat(@Param("draw") long draw,
                   @Param("desk") long desk,
                   @Param("seatNo") int seatNo,
                   @Param("registration") long registration);
}
