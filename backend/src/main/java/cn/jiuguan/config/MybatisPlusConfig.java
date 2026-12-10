package cn.jiuguan.config;

import org.mybatis.spring.annotation.MapperScan;
import org.springframework.context.annotation.Configuration;

/**
 * MyBatis-Plus 装配。Mapper 接口统一放在 {@code cn.jiuguan.mapper}，
 * 对应的 XML 放在 {@code src/main/resources/mapper}。
 *
 * <p>分页拦截器暂未注册：本项目所有列表查询都靠 SQL 里的 LIMIT 控制规模，
 * 需要分页时再引入 mybatis-plus-jsqlparser。
 */
@Configuration
@MapperScan("cn.jiuguan.mapper")
public class MybatisPlusConfig {
}
