package cn.jiuguan.mapper;

import java.util.List;
import java.util.Set;
import org.apache.ibatis.annotations.Param;

public interface LeaderboardMapper {
    record Entry(long userId, long place, String name, boolean anonymous, long points, long games, Long gap) {}

    Set<Long> leadingHosts(@Param("season") Long season);

    List<Entry> ranked(@Param("mode") String mode, @Param("season") Long season, @Param("viewer") Long viewer);
}
