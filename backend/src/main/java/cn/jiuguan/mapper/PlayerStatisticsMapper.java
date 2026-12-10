package cn.jiuguan.mapper;

import cn.jiuguan.mapper.model.CaptainCarsRow;
import cn.jiuguan.mapper.model.PlayerPlacementRow;
import cn.jiuguan.mapper.model.PlayerSummaryRow;
import java.util.List;
import org.apache.ibatis.annotations.Param;

/**
 * 个人统计与成就。全部是聚合与跨表关联，没有单表实体，所以不继承 BaseMapper。
 *
 * <p>连胜必须按时间顺序逐局累计，所以这里只取「选手 + 名次」，
 * 顺序和累计逻辑留在服务层。
 */
public interface PlayerStatisticsMapper {

    /** 个人页汇总：参加过的车队数、两类玩法的战绩、参赛过的赛事数。 */
    PlayerSummaryRow selectSummary(@Param("player") long player);

    /** 在休闲局里名次落后于参照玩家的用户。参照玩家为空时调用方不会来查。 */
    List<String> selectBelowMao(@Param("players") List<Long> players, @Param("mao") String mao);

    /** 队长发过的完整车数量，用于「金牌司机」成就。 */
    List<CaptainCarsRow> selectCompletedCarsByCaptain(@Param("players") List<Long> players);

    /** 休闲局名次，按确认时间排序。 */
    List<PlayerPlacementRow> selectCasualPlacements(@Param("players") List<Long> players);

    /** 竞技局名次，按对局确认时间排序。 */
    List<PlayerPlacementRow> selectCompetitionPlacements(@Param("players") List<Long> players);
}
