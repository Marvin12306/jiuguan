package cn.jiuguan.mapper;

import cn.jiuguan.mapper.model.CarEligibilityRow;
import cn.jiuguan.mapper.model.CarReminderDueRow;
import cn.jiuguan.mapper.model.CarReminderStatusRow;
import cn.jiuguan.mapper.model.EventReminderDueRow;
import cn.jiuguan.mapper.model.EventReminderStatusRow;
import cn.jiuguan.mapper.model.ReminderDeliveryRow;
import java.util.List;
import org.apache.ibatis.annotations.Param;

/**
 * 微信订阅提醒。两张表的主键都是 (业务 ID, 用户, app_id, template_id) 复合键，
 * 状态流转靠带条件的 UPDATE 抢占，所以全部走 XML，不继承 BaseMapper。
 */
public interface WechatReminderMapper {

    // ---- 车队：订阅入口 ----

    /** 是否已经订阅过。满员模板要同时认旧模板 ID，避免迁移期重复订阅。 */
    boolean existsCarSubscription(@Param("carId") long carId, @Param("userId") long userId,
                                  @Param("appId") String appId, @Param("templateId") String templateId,
                                  @Param("legacyTemplateId") String legacyTemplateId);

    /** 订阅车队提醒；已存在则什么都不改。 */
    int insertCarSubscription(@Param("carId") long carId, @Param("userId") long userId,
                              @Param("appId") String appId, @Param("templateId") String templateId);

    /** 车队是否可订阅，以及该用哪个模板。查不到返回 null。 */
    CarEligibilityRow selectCarEligibility(@Param("appId") String appId, @Param("carId") long carId,
                                           @Param("userId") long userId);

    /**
     * 车队提醒的可订阅性诊断：每个条件单独成列，用来区分不可订阅的原因。
     * 车队不存在时返回 null。
     */
    CarReminderStatusRow selectCarReminderStatus(@Param("appId") String appId, @Param("carId") long carId,
                                                 @Param("userId") long userId);

    /**
     * 赛事提醒的可订阅性诊断。赛事不存在时返回 null。
     */
    EventReminderStatusRow selectEventReminderStatus(@Param("appId") String appId, @Param("eventId") long eventId,
                                                     @Param("userId") long userId);

    // ---- 车队：投递 ----

    /** 到点且条件满足的待发提醒，每次最多 4 条。 */
    List<CarReminderDueRow> selectDueCarReminders(@Param("appId") String appId,
                                                  @Param("templateId") String templateId,
                                                  @Param("full") boolean full);

    /** 投递内容：openid、车队标题和提醒时间。查不到返回 null。 */
    ReminderDeliveryRow selectCarDelivery(@Param("appId") String appId, @Param("carId") long carId,
                                          @Param("userId") long userId, @Param("full") boolean full);

    /** 带前置状态的状态流转，抢占成功返回 1。 */
    int updateCarReminderState(@Param("next") String next, @Param("carId") long carId,
                               @Param("userId") long userId, @Param("appId") String appId,
                               @Param("templateId") String templateId, @Param("previous") String previous);

    /** 过了发车时间或车队已解散的待发提醒直接作废。 */
    int expireCarReminders();

    // ---- 赛事 ----

    boolean existsEventSubscription(@Param("eventId") long eventId, @Param("userId") long userId,
                                    @Param("appId") String appId, @Param("templateId") String templateId);

    int insertEventSubscription(@Param("eventId") long eventId, @Param("userId") long userId,
                                @Param("appId") String appId, @Param("templateId") String templateId);

    /** 已确认报名、绑了微信、赛事还没开始且仍在可抽签状态。 */
    boolean canSubscribeToEvent(@Param("appId") String appId, @Param("eventId") long eventId,
                                @Param("userId") long userId);

    /** 赛事已取消、已完赛或开赛超过 15 分钟的待发提醒直接作废。 */
    int expireEventReminders();

    /** 已到开赛时间的待发提醒，每次最多 20 条。 */
    List<EventReminderDueRow> selectDueEventReminders(@Param("appId") String appId,
                                                      @Param("templateId") String templateId);

    /** 抢占一条赛事提醒；报名状态或赛事状态已变时返回 0。 */
    int claimEventReminder(@Param("eventId") long eventId, @Param("userId") long userId,
                           @Param("appId") String appId, @Param("templateId") String templateId);

    /** 把抢占中的赛事提醒落到最终状态。 */
    int finishEventReminder(@Param("state") String state, @Param("eventId") long eventId,
                            @Param("userId") long userId, @Param("appId") String appId,
                            @Param("templateId") String templateId);
}
