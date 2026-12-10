package cn.jiuguan.mapper;

import cn.jiuguan.entity.EventTableEntity;
import com.baomidou.mybatisplus.core.mapper.BaseMapper;

/** 分桌。表上有 (draw_id, table_no) 唯一约束。 */
public interface EventTableMapper extends BaseMapper<EventTableEntity> {
}
