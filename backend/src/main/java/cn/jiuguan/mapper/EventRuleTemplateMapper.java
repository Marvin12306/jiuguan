package cn.jiuguan.mapper;

import cn.jiuguan.dto.EventTemplate;
import cn.jiuguan.entity.EventRuleTemplate;
import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import java.util.List;
import org.apache.ibatis.annotations.Param;

/**
 * 赛制模板。owner_id 为空的是平台内置模板，非空的属于某个玩家。
 */
public interface EventRuleTemplateMapper extends BaseMapper<EventRuleTemplate> {

    /** 平台模板加自己的模板；自建模板排在后面。 */
    List<EventTemplate> selectVisible(@Param("owner") long owner);

    /** 只能用平台模板或自己的模板；查不到返回 null。 */
    EventTemplate selectAllowed(@Param("id") long id, @Param("owner") long owner);

    /**
     * 找参数完全相同的已有模板，返回它的标题；没有则返回 null。
     * 自建模板不允许和内置模板或自己的模板重复。
     */
    String selectDuplicateTitle(@Param("owner") long owner,
                                @Param("singleTable") boolean singleTable,
                                @Param("regularGames") int regularGames,
                                @Param("advancePerTable") Integer advancePerTable,
                                @Param("advanceTotals") String advanceTotals,
                                @Param("rotationEvery") Integer rotationEvery,
                                @Param("finalKind") String finalKind,
                                @Param("finalGames") Integer finalGames,
                                @Param("finalThreshold") Integer finalThreshold,
                                @Param("checkThreshold") Integer checkThreshold,
                                @Param("teamMode") String teamMode,
                                @Param("teamSize") Integer teamSize,
                                @Param("teammatesTogether") Boolean teammatesTogether,
                                @Param("advanceByTeamScore") boolean advanceByTeamScore);
}
