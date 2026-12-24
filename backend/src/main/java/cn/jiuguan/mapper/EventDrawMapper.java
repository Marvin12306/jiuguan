package cn.jiuguan.mapper;

import cn.jiuguan.common.EventTeamSettings;
import cn.jiuguan.entity.EventDraw;
import cn.jiuguan.mapper.model.EventDrawEntryRow;
import cn.jiuguan.mapper.model.EventDrawRule;
import cn.jiuguan.mapper.model.EventDrawTeamRules;
import cn.jiuguan.mapper.model.EventTeamIdRow;
import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import java.util.List;
import org.apache.ibatis.annotations.Param;

/**
 * 抽签：到期扫描、读取赛制与选手、写入抽签与名单。
 *
 * <p>分桌的随机性靠 {@code random_seed} 落库保证可复现，算法版本固定为 shuffle-v1。
 * 抽签行本身用 {@link BaseMapper#insert} 写入并回填自增 ID；阶段行在
 * {@link EventStageMapper}，桌和座位在 {@link EventTableMapper} /
 * {@link EventTableSeatMapper}。
 */
public interface EventDrawMapper extends BaseMapper<EventDraw> {

    /** 报名已截止、等待抽签的赛事，按截止时间排序，每次最多 100 个。 */
    List<Long> selectDueEvents();

    @org.apache.ibatis.annotations.Select("SELECT JSON_VALUE(rules,'$.rotationEvery') IS NOT NULL FROM event_rule_versions WHERE id=#{version}")
    boolean rotating(@Param("version") long version);

    /**
     * 赛事是否仍处于「报名中且已过截止时间」，加行锁。
     * 返回包装类型：赛事不存在时没有行，MyBatis 会给 null。
     */
    Boolean isDueForDraw(@Param("eventId") long eventId);

    /** 按赛事的生效规则版本取抽签参数。 */
    EventDrawRule selectRuleForEvent(@Param("eventId") long eventId);

    /** 按规则版本取抽签参数，用于晋级后的下一轮。 */
    EventDrawRule selectRuleByVersion(@Param("versionId") long versionId);

    /** 本轮有效选手：已确认报名、账号正常、已登记战网 ID。 */
    List<EventDrawEntryRow> selectEntries(@Param("eventId") long eventId);

    /** 赛事上的战队模式与每队人数。 */
    EventTeamSettings selectTeamSettings(@Param("eventId") long eventId);

    /** 即时赛报名结束时是否没满员。 */
    boolean isInstantAndNotFull(@Param("eventId") long eventId, @Param("entries") int entries);

    /** 赛事上的战队分桌设置：是否同桌、是否按团队总分晋级、每队人数。 */
    EventDrawTeamRules selectTeamRules(@Param("eventId") long eventId);

    /** 报名 ID 到战队 ID 的映射，用于把同队选手排在一起。 */
    List<EventTeamIdRow> selectTeamIds(@Param("eventId") long eventId);

    /** 已存在但还没出结果的阶段，报名延期后会复用它并递增 revision。 */
    Long selectPendingStage(@Param("eventId") long eventId, @Param("stageNo") int stageNo);

    /** 该阶段下一份抽签的 revision。 */
    int nextRevision(@Param("stageId") long stageId);

    /**
     * 写入抽签行并回填自增 ID。published_at 由数据库时钟决定：
     * status 为 published 时填当前时间，blocked 时留空。
     */
    int insertDraw(EventDraw draw);

    /** 写入抽签选手名单。source 为 cutoff（截止抽签）或 advanced（晋级抽签）。 */
    int insertEntry(@Param("draw") long draw,
                    @Param("eventId") long eventId,
                    @Param("registration") long registration,
                    @Param("gameId") String gameId,
                    @Param("source") String source);

    /** 抽签完成后把赛事推进到 drawn 或 draw_blocked，并记下报名锁定时间。 */
    int updateEventAfterDraw(@Param("eventId") long eventId, @Param("status") String status);
}
