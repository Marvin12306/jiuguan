package cn.jiuguan.mapper;

import cn.jiuguan.entity.EventStage;
import cn.jiuguan.mapper.model.EventHistoryTableRow;
import cn.jiuguan.mapper.model.EventScoreResultRow;
import cn.jiuguan.mapper.model.EventStageRow;
import cn.jiuguan.mapper.model.EventStageStandingRow;
import cn.jiuguan.mapper.model.EventTableRow;
import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import java.util.List;
import org.apache.ibatis.annotations.Param;

/**
 * 赛事阶段与结算。
 *
 * <p>这个 Mapper 的 XML 还托管两段被别处共用的 SQL 片段：{@code CaptainSeat}（每桌队长）
 * 和 {@code TeamRankOrder}（团队总分相同时的决胜顺序）。跨命名空间 include 见
 * EventTableSeatMapper.xml 和 EventDrawViewMapper.xml。
 */
public interface EventStageMapper extends BaseMapper<EventStage> {

    /** 局号最大的阶段。赛事还没分桌时返回 null。 */
    EventStageRow selectCurrent(@Param("eventId") long eventId);
    @org.apache.ibatis.annotations.Update("UPDATE event_stages SET review_due=1 WHERE id=#{id} AND review_mode=1 AND kind='qualifier'")
    int awaitReview(long id);

    record TeamPoints(String name, int points, int games) {}
    List<TeamPoints> liveTeamPoints(long stage);

    List<Long> selectFinalTeamOrder(@Param("stage") long stage);

    Long selectCompletedId(@Param("event") long event, @Param("number") int number);


    List<EventTableRow> selectTables(@Param("stageId") long stageId);

    /** 已结算阶段里标记为晋级的选手。 */
    List<Long> selectSettledQualifiers(@Param("stageId") long stageId);

    /** 决赛最终名次，取最新一次结算修订。 */
    List<EventScoreResultRow> selectFinalResults(@Param("eventId") long eventId);

    /** 历史页：有已确认对局的桌。 */
    List<EventHistoryTableRow> selectHistoryTables(@Param("eventId") long eventId);

    /** 团队赛按整队总分取前 quota 队，再展开成选手。 */
    List<Long> selectTeamQualifiers(@Param("stageId") long stageId,
                                    @Param("quota") long quota,
                                    @Param("eventId") long eventId);

    int insertStanding(EventStageStandingRow row);

    int insertFinalResult(@Param("eventId") long eventId,
                          @Param("registration") long registration,
                          @Param("finalRank") int finalRank,
                          @Param("points") int points,
                          @Param("actor") long actor);

    int complete(@Param("stageId") long stageId);

    /** 报名延期后复用待定阶段：改赛制参数和状态，阶段 ID 不变。 */
    int updateForRedraw(@Param("stageId") long stageId,
                        @Param("kind") String kind,
                        @Param("advanceTotal") Integer advanceTotal,
                        @Param("gameLimit") Integer gameLimit,
                        @Param("pointsThreshold") Integer pointsThreshold,
                        @Param("status") String status);

    int markRunning(@Param("stageId") long stageId);
}
