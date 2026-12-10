package cn.jiuguan.mapper;

import cn.jiuguan.mapper.model.EventDrawSeatRow;
import cn.jiuguan.mapper.model.EventTeamStandingRow;
import java.util.List;
import org.apache.ibatis.annotations.Param;

/**
 * 赛事详情里的两张只读视图：分桌座位和团队总分。
 *
 * <p>不继承 BaseMapper：这两条查询跨了阶段、抽签、桌、座位、报名、抽签名单和结算七张表，
 * 没有对应的实体。
 */
public interface EventDrawViewMapper {

    List<EventDrawSeatRow> selectDrawSeats(@Param("eventId") long eventId);

    List<EventTeamStandingRow> selectTeamStandings(@Param("eventId") long eventId);
}
