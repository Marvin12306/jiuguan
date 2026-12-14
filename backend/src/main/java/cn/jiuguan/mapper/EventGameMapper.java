package cn.jiuguan.mapper;

import cn.jiuguan.entity.EventGame;
import cn.jiuguan.mapper.model.EventGameRankRow;
import cn.jiuguan.mapper.model.EventNextGameRow;
import cn.jiuguan.mapper.model.EventRankClaimRow;
import java.util.List;
import org.apache.ibatis.annotations.Param;

/**
 * 对局与对局成绩。
 *
 * <p>不继承 BaseMapper：event_game_results 的主键是 (game_id, seat_id) 复合键，
 * {@code rank} 是保留字、{@code points} 是生成列。
 */
public interface EventGameMapper {

    /** 每张桌下一局的局号，批量取回避免按桌循环。 */
    List<EventNextGameRow> selectNextGames(@Param("desks") List<Long> desks);

    Integer selectNextGame(@Param("desk") long desk);

    /** 多桌的已确认成绩，Service 负责按桌按选手聚合。 */
    List<EventGameRankRow> selectConfirmedRanks(@Param("desks") List<Long> desks);

    /** 各桌当前未确认对局里已登记的名次。每桌最多只有一局 open，不用再按局号过滤。 */
    List<EventRankClaimRow> selectOpenRankClaims(@Param("desks") List<Long> desks);

    Long selectOpenGame(@Param("desk") long desk, @Param("number") int number);

    /** 首次报分时开一局，自增主键回填到传入对象的 id 字段。 */
    int insertGame(EventGame game);

    boolean existsRankTaken(@Param("game") long game, @Param("rank") int rank, @Param("seat") long seat);

    int upsertResult(@Param("game") long game,
                     @Param("desk") long desk,
                     @Param("seat") long seat,
                     @Param("rank") int rank,
                     @Param("actor") long actor);

    record ScoreState(long version, Integer rank) {}

    ScoreState scoreState(@Param("game") long game, @Param("seat") long seat);

    int clearSubmittedRank(@Param("game") long game, @Param("seat") long seat, @Param("rank") int rank);

    /** 在座选手都登记了名次且没有重复。 */
    boolean isScorecardComplete(@Param("game") long game, @Param("desk") long desk);

    int confirmResults(@Param("game") long game);

    int confirmGame(@Param("game") long game, @Param("actor") long actor);

    boolean hasStartedReporting(@Param("desk") long desk);
}
