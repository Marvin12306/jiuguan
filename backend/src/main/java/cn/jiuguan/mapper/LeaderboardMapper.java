package cn.jiuguan.mapper;

import cn.jiuguan.dto.LeaderboardRow;
import java.util.List;

/**
 * 积分榜。两种模式都是「先按人汇总，再排名取前 100」，只在汇总的来源表上不同。
 *
 * <p>不继承 BaseMapper：这里的查询是窗口函数加聚合，没有对应的单表实体。
 */
public interface LeaderboardMapper {

    /** 休闲榜：已确认车队对局的积分合计。 */
    List<LeaderboardRow> selectCasual();

    /** 竞技榜：未取消赛事里已确认对局的积分合计。 */
    List<LeaderboardRow> selectCompetition();
}
