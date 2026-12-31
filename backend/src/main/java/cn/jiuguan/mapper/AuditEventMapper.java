package cn.jiuguan.mapper;

import cn.jiuguan.entity.AuditEvent;
import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import org.apache.ibatis.annotations.Param;

/**
 * 操作审计流水。
 *
 * <p>普通审计记录直接用 {@link BaseMapper#insert}；
 * 需要在数据库侧拼 JSON 的记录走 XML，避免把 JSON 构造逻辑搬进 Java。
 */
public interface AuditEventMapper extends BaseMapper<AuditEvent> {
    void insertReducedDraw(@Param("actor") long actor, @Param("event") long event,
                           @Param("capacity") int capacity, @Param("count") int count,
                           @Param("players") int players, @Param("moved") String moved);

    /** 记录一次状态流转，before/after 用 JSON_OBJECT 包一层 status。 */
    int insertStatusChange(@Param("actorId") Long actorId,
                           @Param("action") String action,
                           @Param("objectType") String objectType,
                           @Param("objectKey") String objectKey,
                           @Param("reason") String reason,
                           @Param("beforeStatus") String beforeStatus,
                           @Param("afterStatus") String afterStatus);

    /** 车队动作流水：发车、上车、锁车、确认本局等，不带前后状态。 */
    int insertCarAction(@Param("actorId") long actorId,
                        @Param("action") String action,
                        @Param("objectKey") String objectKey,
                        @Param("carId") long carId);

    /** 系统自动确认成绩并解散车队，actor 为空。 */
    int insertCarRoundAutoConfirmed(@Param("carId") long carId,
                                    @Param("objectKey") String objectKey,
                                    @Param("reason") String reason);

    /** 运营取消车队，带取消前状态。 */
    int insertCarModerationCancelled(@Param("actorId") long actorId,
                                     @Param("carId") long carId,
                                     @Param("objectKey") String objectKey,
                                     @Param("reason") String reason,
                                     @Param("beforeStatus") String beforeStatus);

    /** 招募闲置自动解散，actor 为空。 */
    int insertCarIdleDisbanded(@Param("carId") long carId,
                               @Param("objectKey") String objectKey,
                               @Param("reason") String reason);

    /** 车队是否产生过某个动作，用于详情页区分「系统解散」和「队长解散」。 */
    boolean existsCarAction(@Param("carId") long carId, @Param("action") String action);

    /** 赛事动作流水：发布、报名、赞助登记等，不带前后状态。 */
    int insertEventAction(@Param("actorId") long actorId,
                          @Param("eventId") long eventId,
                          @Param("action") String action,
                          @Param("objectKey") String objectKey);

    /** 改赛事标题和时间，同时记录改动前后的完整快照。 */
    int insertEventDetailsUpdated(@Param("actorId") long actorId,
                                  @Param("eventId") long eventId,
                                  @Param("objectKey") String objectKey,
                                  @Param("reason") String reason,
                                  @Param("beforeStatus") String beforeStatus,
                                  @Param("beforeTitle") String beforeTitle,
                                  @Param("beforeInstructions") String beforeInstructions,
                                  @Param("beforeSignupClosesAt") String beforeSignupClosesAt,
                                  @Param("beforeStartsAt") String beforeStartsAt,
                                  @Param("afterStatus") String afterStatus,
                                  @Param("afterTitle") String afterTitle,
                                  @Param("afterInstructions") String afterInstructions,
                                  @Param("afterSignupClosesAt") String afterSignupClosesAt,
                                  @Param("afterStartsAt") String afterStartsAt);

    /** 取消赛事，顺带记下被一并关闭的待确认赞助笔数。 */
    int insertEventCancelled(@Param("actorId") long actorId,
                             @Param("eventId") long eventId,
                             @Param("objectKey") String objectKey,
                             @Param("reason") String reason,
                             @Param("closedPendingSponsorships") int closedPendingSponsorships);

    int insertEventSponsorRefunded(@Param("actorId") long actorId,
                                   @Param("eventId") long eventId,
                                   @Param("objectKey") String objectKey,
                                   @Param("note") String note);

    /** 登记对局名次；改之前的名次从库里现取，所以这里要在 SQL 里带子查询。 */
    int insertScoreReportedAudit(@Param("eventId") long eventId,
                                 @Param("actorId") long actorId,
                                 @Param("objectKey") String objectKey,
                                 @Param("game") long game,
                                 @Param("seat") long seat,
                                 @Param("rank") int rank);

    int insertRankClearedAudit(@Param("eventId") long eventId,
                               @Param("actorId") long actorId,
                               @Param("objectKey") String objectKey,
                               @Param("rank") int rank);

    int insertGameConfirmedAudit(@Param("eventId") long eventId,
                                 @Param("actorId") long actorId,
                                 @Param("objectKey") String objectKey);

    /** 只移除选手、没有补位。 */
    int insertAbsentRemovedAudit(@Param("actorId") long actorId,
                                 @Param("eventId") long eventId,
                                 @Param("objectKey") String objectKey,
                                 @Param("reason") String reason,
                                 @Param("registrationId") long registrationId,
                                 @Param("seatNumber") int seatNumber,
                                 @Param("tableId") long tableId);

    int insertAbsentReplacedAudit(@Param("actorId") long actorId,
                                  @Param("eventId") long eventId,
                                  @Param("objectKey") String objectKey,
                                  @Param("reason") String reason,
                                  @Param("beforeRegistrationId") long beforeRegistrationId,
                                  @Param("beforeSeatNumber") int beforeSeatNumber,
                                  @Param("tableId") long tableId,
                                  @Param("afterRegistrationId") long afterRegistrationId,
                                  @Param("afterSeatNumber") int afterSeatNumber);

    /** 运营变更玩家状态，前后状态各记一份。 */
    int insertPlayerStatusUpdated(@Param("actorId") long actorId,
                                  @Param("objectKey") String objectKey,
                                  @Param("reason") String reason,
                                  @Param("beforeStatus") String beforeStatus,
                                  @Param("afterStatus") String afterStatus);

    /** 授予或撤销平台管理员权限。 */
    int insertPlayerPermissionsUpdated(@Param("actorId") long actorId,
                                       @Param("objectKey") String objectKey,
                                       @Param("reason") String reason,
                                       @Param("beforeAdministrator") boolean beforeAdministrator,
                                       @Param("afterAdministrator") boolean afterAdministrator);

    /** 运营重置玩家网页密码；不记密码本身，只记动作和理由。 */
    int insertAdminPasswordReset(@Param("actorId") long actorId,
                                 @Param("objectKey") String objectKey,
                                 @Param("reason") String reason);

    /** 玩家或管理员自己改密码。 */
    int insertPasswordChanged(@Param("actorId") long actorId,
                              @Param("action") String action,
                              @Param("objectKey") String objectKey);

    /** 抽签发布或因人数不足被拦下；抽签没有操作者，actor 为空。 */
    int insertDrawAudit(@Param("eventId") long eventId,
                        @Param("blocked") boolean blocked,
                        @Param("objectKey") String objectKey);

    /** 奖励方案与发放记录的动作流水，object_type 固定为 event_reward。 */
    int insertRewardAudit(@Param("eventId") long eventId,
                          @Param("actorId") long actorId,
                          @Param("action") String action,
                          @Param("objectKey") String objectKey);
}
