package cn.jiuguan.mapper;

import cn.jiuguan.dto.EventRewardItem;
import cn.jiuguan.entity.EventPrizeItem;
import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import java.util.List;
import org.apache.ibatis.annotations.Param;

/**
 * 奖励方案项。现金项靠生成列 cash_final_rank 上的唯一索引保证「每个名次最多一笔现金」。
 */
public interface EventPrizeItemMapper extends BaseMapper<EventPrizeItem> {

    List<EventRewardItem> selectByEvent(@Param("eventId") long eventId);

    /** 已分配的现金总额；没有现金项时返回 0。 */
    long sumAllocated(@Param("eventId") long eventId);

    /** 方案是否已锁定，锁定后不能再改。 */
    int lock(@Param("eventId") long eventId);

    /** 删除方案项；必须带上 event_id，避免跨赛事误删。 */
    int deleteByEventAndId(@Param("eventId") long eventId, @Param("item") long item);
}
