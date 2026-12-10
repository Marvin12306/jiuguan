package cn.jiuguan.mapper;

import java.time.LocalDate;
import org.apache.ibatis.annotations.Param;

/**
 * 每日车号。
 *
 * <p>取号必须原子：唯一键上的行锁保证并发发车各拿一个号，
 * {@code LAST_INSERT_ID(expr)} 保证取回的是本次语句写入的值。
 */
public interface CarDailySequenceMapper {

    /**
     * 建行或自增一步到位。种子必须是「当天已有车队数 + 1」，
     * 因为 car_daily_sequences 有 CHECK (last_number > 0)，当天没有车队时种子不能是 0。
     */
    int reserve(@Param("carDate") LocalDate carDate, @Param("seed") long seed);

    /** 上一次 {@link #reserve} 在本连接上写入的号。 */
    long selectLastReserved();
}
