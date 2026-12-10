package cn.jiuguan.mapper;

import cn.jiuguan.entity.CarRound;
import cn.jiuguan.mapper.model.CurrentRound;
import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import org.apache.ibatis.annotations.Param;

/** 车队对局。每队最多一个未确认局，由 open_car_id 生成列上的唯一索引保证。 */
public interface CarRoundMapper extends BaseMapper<CarRound> {

    /** 局号最大的一局。车队至少有一局，所以一定有一行。 */
    CurrentRound selectCurrent(@Param("carId") long carId);

    /** 指定局是否已确认，用于「重复点下一局」的幂等判断。 */
    boolean existsConfirmed(@Param("id") long id, @Param("carId") long carId, @Param("roundNo") int roundNo);

    int markConfirmed(@Param("id") long id,
                      @Param("confirmedBy") Long confirmedBy,
                      @Param("automaticallyConfirmed") boolean automaticallyConfirmed);

    int voidRound(@Param("id") long id);

    boolean selectAutomaticallyConfirmed(@Param("id") long id);
}
