package cn.jiuguan.mapper;

import cn.jiuguan.entity.AppUser;
import cn.jiuguan.mapper.model.AdminPlayerRow;
import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import java.util.List;
import org.apache.ibatis.annotations.Param;

/**
 * 玩家账号。简单读写走 {@link BaseMapper}，跨表查询和加锁语句走 XML。
 *
 * <p>active_game_id 是生成列，实体里没有映射，所以 INSERT/UPDATE 不会碰它。
 */
public interface AppUserMapper extends BaseMapper<AppUser> {

    /** 给玩家行加锁，用于「一人同时只能在一辆车」这类串行化判断。 */
    Long selectIdForUpdate(@Param("userId") long userId);

    /** 按战网 ID 找正常状态的玩家；active_game_id 存的是小写形式。 */
    Long selectIdByGameId(@Param("gameId") String gameId);

    /**
     * 按 ID 升序给多行加锁。权限变更要同时锁操作者和目标，固定顺序避免死锁。
     * 返回值只用于确认行存在，调用方不关心内容。
     */
    List<Long> selectIdsForUpdate(@Param("ids") List<Long> ids);

    /**
     * 运营后台的玩家档案，带网页登录名和两种登录方式是否已开通。
     *
     * @param lock 为真时加行锁（{@code FOR UPDATE OF u}），用于状态与权限变更
     */
    AdminPlayerRow selectAdminRecord(@Param("id") long id, @Param("lock") boolean lock);
}
