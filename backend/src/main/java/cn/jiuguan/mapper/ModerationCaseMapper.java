package cn.jiuguan.mapper;

import cn.jiuguan.entity.ModerationCase;
import cn.jiuguan.mapper.model.ModerationCaseRow;
import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import java.util.List;
import org.apache.ibatis.annotations.Param;

/**
 * 举报与成绩异议工单。
 *
 * <p>单表读写走 {@link BaseMapper} 与 LambdaQueryWrapper；
 * 需要连接、动态筛选或行锁的语句写在 {@code mapper/ModerationCaseMapper.xml}。
 *
 * <p>其中 {@code selectEventStatus}、{@code isEventParticipant}、{@code selectCarId}
 * 属于赛事/车队域的读取，目前临时挂在这里，等这两个模块迁移后挪到各自的 Mapper。
 */
public interface ModerationCaseMapper extends BaseMapper<ModerationCase> {

    /** 举报人自己的工单列表，最新的在前。 */
    List<ModerationCaseRow> selectMine(@Param("reporterId") long reporterId);

    /** 运营后台工单队列。status、kind 为空字符串表示不过滤；未结案的排前面。 */
    List<ModerationCaseRow> selectQueue(@Param("status") String status, @Param("kind") String kind);

    /** 读工单并加行锁，供状态流转串行化。 */
    ModerationCase selectForUpdate(@Param("id") long id);

    /** 结案：同时写处理人、结论和数据库侧的结案时间。 */
    int closeCase(@Param("id") long id,
                  @Param("status") String status,
                  @Param("resolvedBy") long resolvedBy,
                  @Param("resolution") String resolution);

    /** 只流转状态，不结案。 */
    int updateStatus(@Param("id") long id, @Param("status") String status);

    /** 锁住举报人行，防止同一用户并发提交重复工单。 */
    Long lockReporter(@Param("userId") long userId);

    String selectEventStatus(@Param("eventId") long eventId);

    /** 是否在已发布的抽签名单里（即实际参赛者）。 */
    boolean isEventParticipant(@Param("eventId") long eventId, @Param("userId") long userId);

    Long selectCarId(@Param("carId") long carId);
}
