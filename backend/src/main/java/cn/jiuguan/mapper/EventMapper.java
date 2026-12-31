package cn.jiuguan.mapper;

import cn.jiuguan.entity.Event;
import cn.jiuguan.mapper.model.EventRefreshRow;
import cn.jiuguan.mapper.model.EventRow;
import cn.jiuguan.mapper.model.LockedEvent;
import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import java.time.LocalDateTime;
import java.util.List;
import org.apache.ibatis.annotations.Param;

/**
 * 赛事主表。摘要查询带主办方、规则版本、奖池和冠军信息，
 * 写操作前读的「报名窗口是否开放」等时间判断也在 SQL 里按当前时间算，不落库。
 */
public interface EventMapper extends BaseMapper<Event> {

    List<EventRow> selectMine(@Param("player") long player, @Param("before") Long before);

    List<EventRow> selectSummaries();

    EventRow selectSummary(@Param("id") long id);

    /** 读关键字段，可选择加行锁。lock 为 false 时用于只读场景。 */
    LockedEvent selectLocked(@Param("id") long id, @Param("lock") boolean lock);

    EventRefreshRow selectRefreshVersion(@Param("id") long id);

    /** 抽签被阻断时的原因。 */
    String selectDrawIssueReason(@Param("id") long id);

    /** 取消赛事时记录的原因。 */
    String selectCancellationReason(@Param("id") long id);

    /** 现在是否还能邀请候补：赛事进行中，且团队赛只到第一轮。 */
    boolean isReserveWindowOpen(@Param("id") long id);

    /** 赛前主动报名替补，与开赛后的邀请替补分开。 */
    boolean isReserveSignupOpen(@Param("id") long id);

    int activateRuleVersion(@Param("id") long id, @Param("versionId") long versionId);

    int updateStatus(@Param("id") long id, @Param("status") String status);

    /** 改标题和两个时间；重新开放报名时清掉报名锁定时间。 */
    int updateDetails(@Param("id") long id,
                      @Param("title") String title,
                      @Param("signupClosesAt") LocalDateTime signupClosesAt,
                      @Param("startsAt") LocalDateTime startsAt,
                      @Param("status") String status);

    /** 即时赛报满名额后把截止和开赛时间挪到当前时刻。 */
    int closeSignupWhenFull(@Param("id") long id);

    /** 成绩模块要的主办方、状态和是否已开赛，可选择加行锁。 */
    cn.jiuguan.mapper.model.EventStateRow selectState(@Param("id") long id, @Param("lock") boolean lock);

    boolean isTeamAdvancement(@Param("id") long id);

    Integer selectTeamSize(@Param("id") long id);

    /** 首次报分把赛事从「已抽签」推进到「进行中」。 */
    int markRunning(@Param("id") long id);

    /** 决赛结算后公开结果。 */
    int publishResults(@Param("id") long id);
}
