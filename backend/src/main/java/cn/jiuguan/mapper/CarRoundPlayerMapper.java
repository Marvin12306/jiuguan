package cn.jiuguan.mapper;

import cn.jiuguan.mapper.model.CarScoreRow;
import java.time.LocalDateTime;
import java.util.List;
import org.apache.ibatis.annotations.Param;

/**
 * 本局玩家名单与成绩。
 *
 * <p>不继承 BaseMapper：主键是 (round_id, user_id) 复合键，且 {@code rank} 是 MySQL 保留字、
 * {@code points} 是生成列，交给 MP 的单列主键模型反而要绕弯，全部语句放 XML 更直接。
 */
public interface CarRoundPlayerMapper {

    List<CarScoreRow> selectScores(@Param("roundId") long roundId);

    Long selectScoreVersion(@Param("roundId") long roundId, @Param("userId") long userId);

    /**
     * 全员名次登记完整时的自动确认截止时间（最后一次登记 + 15 分钟）；
     * 名单不满 8 人或名次有重复时返回 null。
     */
    LocalDateTime selectScorecardDeadline(@Param("roundId") long roundId);

    /** 已锁车、满 8 人、名次齐全且超过 15 分钟未确认的车队。 */
    List<Long> selectCarsDueForAutoConfirmation();

    boolean existsRankTaken(@Param("roundId") long roundId,
                            @Param("rank") int rank,
                            @Param("userId") long userId);

    boolean existsReported(@Param("roundId") long roundId, @Param("userId") long userId);

    boolean existsSelfReported(@Param("roundId") long roundId, @Param("userId") long userId);

    boolean existsRequestedLeave(@Param("roundId") long roundId, @Param("userId") long userId);

    /** 本次填补空缺前，队长已保留本局成绩并提前下车。 */
    boolean canAutoConfirmOnReport(@Param("roundId") long roundId, @Param("userId") long userId);

    boolean existsPendingDeparture(@Param("roundId") long roundId);

    /** 把本局有效名单里的玩家插进成绩表；重复插入时清空原有名次。 */
    int upsertForJoin(@Param("roundId") long roundId,
                      @Param("carId") long carId,
                      @Param("membershipId") long membershipId,
                      @Param("userId") long userId,
                      @Param("gameId") String gameId);

    /** 开新局时把当前在车成员整体写进成绩表。 */
    int insertForNewRound(@Param("roundId") long roundId, @Param("carId") long carId);

    /** 记名次并同时写审计；玩家不在本局有效名单时返回 0。 */
    int insertRankAudit(@Param("actorId") long actorId,
                        @Param("rank") int rank,
                        @Param("roundId") long roundId,
                        @Param("userId") long userId);

    int updateRank(@Param("actorId") long actorId,
                   @Param("rank") int rank,
                   @Param("roundId") long roundId,
                   @Param("userId") long userId);

    /** 只清掉指定名次；名次已变时返回 0。 */
    int clearRank(@Param("roundId") long roundId, @Param("userId") long userId, @Param("rank") int rank);

    int insertRankClearedAudit(@Param("actorId") long actorId,
                               @Param("roundId") long roundId,
                               @Param("userId") long userId,
                               @Param("carId") long carId,
                               @Param("rank") int rank);

    int requestLeave(@Param("roundId") long roundId, @Param("userId") long userId);

    int exclude(@Param("roundId") long roundId, @Param("userId") long userId);

    /**
     * 玩家是否还在别的进行中车队里。已锁车且本局满 8 人的车队也算，
     * 因为那种车队随时可能开始报分，不能再加入第二辆。
     */
    Long selectOtherActiveCar(@Param("userId") long userId, @Param("exceptCarId") long exceptCarId);
}
