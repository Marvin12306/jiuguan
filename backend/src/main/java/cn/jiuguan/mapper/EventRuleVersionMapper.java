package cn.jiuguan.mapper;

import cn.jiuguan.entity.EventRuleVersion;
import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import org.apache.ibatis.annotations.Param;

/** 赛事规则版本。创建赛事时从模板整行复制规则快照，之后不再改规则只改说明。 */
public interface EventRuleVersionMapper extends BaseMapper<EventRuleVersion> {

    /**
     * 按模板生成第 1 版规则，规则内容在数据库侧用 JSON_OBJECT 拼好。
     * 自增主键回填到传入对象的 id 字段。
     */
    int insertFromTemplate(EventRuleVersion version);

    /** 改当前生效版本的说明文字。 */
    int updateActiveInstructions(@Param("eventId") long eventId, @Param("instructions") String instructions);
}
