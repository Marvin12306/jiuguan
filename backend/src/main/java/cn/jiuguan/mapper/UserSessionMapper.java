package cn.jiuguan.mapper;

import cn.jiuguan.mapper.model.SessionPlayer;
import org.apache.ibatis.annotations.Param;

/**
 * 登录会话。token_hash 是主键，没有自增 ID，所以是普通 Mapper，全部走 XML。
 *
 * <p>令牌只存 SHA-256 摘要，不存明文；传入的 tokenHash 是 32 字节数组。
 */
public interface UserSessionMapper {

    /** 签发会话，有效期 12 小时。 */
    int insert(@Param("tokenHash") byte[] tokenHash,
               @Param("userId") long userId,
               @Param("surface") String surface);

    /** 按令牌反查登录者；令牌无效、过期或账号非 active 时返回 null。 */
    SessionPlayer selectPlayer(@Param("tokenHash") byte[] tokenHash, @Param("surface") String surface);

    /** 登出：只删当前 surface 的这一个令牌。 */
    int deleteByToken(@Param("tokenHash") byte[] tokenHash, @Param("surface") String surface);

    /** 账号被限制、改密码、重置密码时，清掉这个账号的全部会话。 */
    int deleteByUser(@Param("userId") long userId);

    /** 撤销管理员权限时，只清管理端会话，保留玩家端登录状态。 */
    int deleteByUserAndSurface(@Param("userId") long userId, @Param("surface") String surface);

    /** 清理已过期的会话行，每次最多 limit 条。 */
    int deleteExpired(@Param("limit") int limit);
}
