package cn.jiuguan.mapper;

import org.apache.ibatis.annotations.Param;

/**
 * 登录身份。一个账号可以同时有网页身份（web/local）和微信身份（wechat_mini），
 * 表上对 (provider, provider_scope, provider_subject) 和 (user_id, provider, provider_scope)
 * 各有一个唯一约束。
 */
public interface AuthIdentityMapper {

    /** 注册时写入网页身份。provider_subject 存小写登录名。 */
    int insertWeb(@Param("userId") long userId, @Param("username") String username);

    /** 绑定微信身份。appId 是 provider_scope，openId 是 provider_subject。 */
    int insertWechat(@Param("userId") long userId,
                     @Param("appId") String appId,
                     @Param("openId") String openId);

    /** 这个账号是否已经绑过当前这个微信。 */
    boolean existsWechat(@Param("userId") long userId,
                         @Param("appId") String appId,
                         @Param("openId") String openId);
}
