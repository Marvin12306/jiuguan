package cn.jiuguan.mapper;

import cn.jiuguan.entity.EventSponsorship;
import cn.jiuguan.mapper.model.EventSponsorRow;
import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import java.util.List;
import org.apache.ibatis.annotations.Param;

/** 赛事赞助登记。追加赞助用 {@link BaseMapper#insert}，初始赞助带确认状态走 XML。 */
public interface EventSponsorshipMapper extends BaseMapper<EventSponsorship> {

    /** 幂等键已存在时返回当时登记的金额，用于判断重复请求是否一致。 */
    Long selectSavedAmount(@Param("eventId") long eventId,
                           @Param("submittedBy") long submittedBy,
                           @Param("requestKey") String requestKey);

    String selectStatus(@Param("id") long id, @Param("eventId") long eventId);

    /** 只认追加赞助，退款入口用。 */
    String selectAdditionalStatus(@Param("id") long id, @Param("eventId") long eventId);

    /** 赞助列表：主办方能看到全部，其他人只看已确认/已退款和自己登记的。 */
    List<EventSponsorRow> selectRows(@Param("eventId") long eventId,
                                     @Param("organizer") boolean organizer,
                                     @Param("actor") long actor);

    /** 初始奖金。赞助商名称只在「标注赞助商」来源时填写。 */
    int insertInitial(@Param("eventId") long eventId, @Param("actor") long actor, @Param("amountFen") long amountFen,
                      @Param("sponsorLabel") String sponsorLabel);

    int confirm(@Param("id") long id, @Param("eventId") long eventId, @Param("actor") long actor);

    int refund(@Param("id") long id, @Param("eventId") long eventId, @Param("actor") long actor);

    /** 取消赛事时把还没确认的追加赞助置为已拒绝，返回影响行数。 */
    int rejectPendingAdditional(@Param("eventId") long eventId);
}
