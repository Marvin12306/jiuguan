package cn.jiuguan.mapper;

import org.apache.ibatis.annotations.Param;

/**
 * 玩家表的少量底层操作。业务查询仍在各模块自己的 Mapper 里，
 * 这里只放跨模块复用的加锁和按战网 ID 定位。
 */
public interface AppUserMapper {

    /** 给玩家行加锁，用于「一人同时只能在一辆车」这类串行化判断。 */
    Long selectIdForUpdate(@Param("userId") long userId);

    /** 按战网 ID 找正常状态的玩家；active_game_id 存的是小写形式。 */
    Long selectIdByGameId(@Param("gameId") String gameId);
}
