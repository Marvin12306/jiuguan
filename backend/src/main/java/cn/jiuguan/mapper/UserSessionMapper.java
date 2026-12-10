package cn.jiuguan.mapper;

import org.apache.ibatis.annotations.Param;

/**
 * 登录会话。token_hash 是主键，没有自增 ID，所以是普通 Mapper，全部走 XML。
 */
public interface UserSessionMapper {

    /** 账号被限制、改密码、重置密码时，清掉这个账号的全部会话。 */
    int deleteByUser(@Param("userId") long userId);

    /** 撤销管理员权限时，只清管理端会话，保留玩家端登录状态。 */
    int deleteByUserAndSurface(@Param("userId") long userId, @Param("surface") String surface);
}
