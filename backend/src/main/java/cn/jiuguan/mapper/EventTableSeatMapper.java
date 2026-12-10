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

    /** 上一轮同来源桌里未晋级的最佳选手。 */
    EventCandidateRow selectNextQualifier(@Param("registration") long registration,
                                          @Param("eventId") long eventId,
                                          @Param("priorRound") int priorRound,
                                          @Param("draw") long draw);

    /** 候补名单第一位。加了行锁，避免两个补位请求抢同一个人。 */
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
