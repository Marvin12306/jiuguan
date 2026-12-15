package cn.jiuguan.mapper;

import cn.jiuguan.entity.CarSession;
import cn.jiuguan.mapper.model.CarRefreshRow;
import cn.jiuguan.mapper.model.CarRow;
import cn.jiuguan.mapper.model.LockedCar;
import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import java.time.LocalDateTime;
import java.util.List;
import org.apache.ibatis.annotations.Param;

/**
 * 车队主表。带成员数子查询的列表/详情走 XML，
 * 状态流转和「招募活动」这类带条件表达式的更新也在 XML 里。
 */
public interface CarSessionMapper extends BaseMapper<CarSession> {

    /** 招募中的车队大厅，按开打时间（未设则按创建时间）排序。 */
    List<CarRow> selectRecruiting();

    /** 我参与且已锁车的车队。 */
    List<CarRow> selectLockedForPlayer(@Param("playerId") long playerId);

    /** 我参与的所有进行中车队（招募中或已锁车）。 */
    List<CarRow> selectActiveForPlayer(@Param("playerId") long playerId);

    List<CarRow> selectPastCars(@Param("player") long player, @Param("before") Long before);

    CarRow selectRow(@Param("id") long id);

    /** 写操作前加行锁，返回队长、容量和状态。 */
    LockedCar selectForUpdate(@Param("id") long id);

    Long selectCaptainId(@Param("id") long id);

    /** 只锁行、不取字段，用于和上下车、锁车串行化。 */
    Long lockById(@Param("id") long id);

    @org.apache.ibatis.annotations.Select("""
        SELECT COALESCE(MAX(id),0) FROM audit_events
        WHERE car_id=#{id} AND action NOT IN ('car.rank_reported','car.rank_cleared')
        """)
    String rosterVersion(long id);

    @org.apache.ibatis.annotations.Select("""
        SELECT EXISTS(SELECT 1 FROM audit_events
          WHERE object_type='car_round_player' AND action='car.rank_reported'
            AND object_key LIKE CONCAT(#{round},':%'))
          OR EXISTS(SELECT 1 FROM car_round_players
            WHERE round_id=#{round} AND excluded_at IS NULL AND reported_at IS NOT NULL)
        """)
    boolean hasScores(long round);

    CarRefreshRow selectRefreshVersion(@Param("id") long id);

    /** 招募未满且连续 30 分钟没有成员变动的车队。 */
    List<Long> selectIdleRecruiting();

    boolean isIdleRecruiting(@Param("id") long id);

    /** 开放/锁车。锁车转招募时顺带刷新招募活动时间。 */
    int updateRecruitment(@Param("id") long id, @Param("status") String status);

    int updateStatus(@Param("id") long id, @Param("status") String status);

    /** 队长下车后转移权限；旧队长条件不匹配时返回 0，调用方回滚本次下车。 */
    int transferCaptain(@Param("id") long id,
                        @Param("oldCaptain") long oldCaptain,
                        @Param("newCaptain") long newCaptain);

    int touchRecruitmentActivity(@Param("id") long id);

    int close(@Param("id") long id, @Param("status") String status);

    /** 当天（北京时间）已创建的车队数，用作每日车号的种子。 */
    long countCreatedBetween(@Param("start") LocalDateTime start, @Param("end") LocalDateTime end);

    /** 已确认局的历史成绩，读 confirmed_car_history 视图。 */
    List<cn.jiuguan.mapper.model.CarHistoryRow> selectHistory(@Param("id") long id);
}
