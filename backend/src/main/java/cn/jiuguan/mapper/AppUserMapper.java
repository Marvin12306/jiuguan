package cn.jiuguan.mapper;

import cn.jiuguan.entity.AppUser;
import cn.jiuguan.mapper.model.AdminPlayerRow;
import cn.jiuguan.mapper.model.LoginCredential;
import cn.jiuguan.mapper.model.WechatAccount;
import cn.jiuguan.mapper.model.WechatTarget;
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

    /** 发车时用锁定读，与同一玩家的并发发车、上车和权限修改串行。 */
    Boolean selectCarCreationAllowed(@Param("userId") long userId, @Param("lock") boolean lock);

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

    // ---- 登录与绑定 ----

    /**
     * 按登录名取登录凭据并加行锁。登录名存的是小写形式。
     * 查不到返回 null；调用方仍要走一次假哈希比对，避免用响应时间探测账号是否存在。
     */
    LoginCredential selectCredentialByUsername(@Param("username") String username);

    /** 按战网 ID 取登录凭据并加行锁。active_game_id 存的是小写形式。 */
    LoginCredential selectCredentialByGameId(@Param("gameId") String gameId);

    /** 按微信身份取账号并加行锁。 */
    WechatAccount selectWechatAccount(@Param("appId") String appId, @Param("openId") String openId);

    /**
     * 按战网 ID 找可绑定的账号并加行锁，同时带出密码哈希和「是否已绑过别的微信」。
     */
    WechatTarget selectWechatTarget(@Param("appId") String appId, @Param("gameId") String gameId);

    /**
     * 开通网页登录的资格：账号正常、已登记战网 ID、且已绑定微信。加行锁。
     * 返回包装类型：账号不存在时没有行，MyBatis 会给 null 而不是 false。
     */
    Boolean selectWebLoginEligible(@Param("userId") long userId);

    /** 是否为正常状态的平台管理员。账号不存在或已非 active 时没有行，返回 null。 */
    Boolean selectActiveAdministrator(@Param("userId") long userId);
}
