package cn.jiuguan.mapper;

import cn.jiuguan.mapper.model.PlayerSummaryRow;
import org.apache.ibatis.annotations.Param;

/** 个人战绩和有效发车次数聚合。 */
public interface PlayerStatisticsMapper {
    PlayerSummaryRow selectSummary(@Param("player") long player, @Param("season") CommunitySeasonMapper.Season season);

    long countHostedRounds(@Param("player") long player, @Param("season") CommunitySeasonMapper.Season season);
}
