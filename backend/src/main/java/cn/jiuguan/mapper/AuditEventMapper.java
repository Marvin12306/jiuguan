package cn.jiuguan.mapper;

import cn.jiuguan.entity.AuditEvent;
import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import org.apache.ibatis.annotations.Param;

/**
 * 操作审计流水。
 *
 * <p>普通审计记录直接用 {@link BaseMapper#insert}；
 * 需要在数据库侧拼 JSON 的记录走 XML，避免把 JSON 构造逻辑搬进 Java。
 */
public interface AuditEventMapper extends BaseMapper<AuditEvent> {

    /** 记录一次状态流转，before/after 用 JSON_OBJECT 包一层 status。 */
    int insertStatusChange(@Param("actorId") Long actorId,
                           @Param("action") String action,
                           @Param("objectType") String objectType,
                           @Param("objectKey") String objectKey,
                           @Param("reason") String reason,
                           @Param("beforeStatus") String beforeStatus,
                           @Param("afterStatus") String afterStatus);
}
