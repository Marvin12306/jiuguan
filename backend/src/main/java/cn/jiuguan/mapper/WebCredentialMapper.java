package cn.jiuguan.mapper;

import org.apache.ibatis.annotations.Param;

/**
 * 网页登录凭据。user_id 是主键，一个账号最多一行。
 * 密码只存 BCrypt 哈希，不存明文。
 */
public interface WebCredentialMapper {

    int insert(@Param("userId") long userId, @Param("passwordHash") String passwordHash);

    /** 改密码时读出当前哈希并加行锁，避免并发改密互相覆盖。 */
    String selectHashForUpdate(@Param("userId") long userId);

    /** 覆盖密码哈希，返回影响行数；0 表示该账号没有网页密码。 */
    int updateHash(@Param("userId") long userId, @Param("passwordHash") String passwordHash);

    boolean exists(@Param("userId") long userId);
}
