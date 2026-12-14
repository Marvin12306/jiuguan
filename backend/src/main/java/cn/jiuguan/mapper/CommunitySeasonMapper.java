package cn.jiuguan.mapper;

import java.time.LocalDateTime;
import java.util.List;
import org.apache.ibatis.annotations.*;

public interface CommunitySeasonMapper {
    record Season(long id, String name, LocalDateTime startsAt, LocalDateTime endsAt) {}

    @Select("SELECT id, name, starts_at, ends_at FROM community_seasons ORDER BY id DESC")
    List<Season> seasons();

    @Select("SELECT active_season_id FROM community_season_clock WHERE id = 1 FOR UPDATE")
    Long lockCurrent();

    @Select("SELECT EXISTS(SELECT 1 FROM community_seasons WHERE id = #{id})")
    boolean exists(long id);

    @Select("SELECT EXISTS(SELECT 1 FROM community_seasons WHERE name = #{name})")
    boolean nameExists(String name);

    @Select("SELECT UTC_TIMESTAMP(6)")
    LocalDateTime now();

    @Update("UPDATE community_seasons SET ends_at = #{at} WHERE id = #{id} AND ends_at IS NULL")
    void close(long id, LocalDateTime at);

    @Insert("INSERT INTO community_seasons(name, starts_at, created_by) VALUES(#{name}, #{at}, #{actor})")
    void create(String name, LocalDateTime at, long actor);

    @Select("SELECT id FROM community_seasons WHERE name = #{name}")
    long findId(String name);

    @Update("UPDATE community_season_clock SET active_season_id = #{id} WHERE id = 1")
    void selectCurrent(long id);

    @Insert("""
        INSERT INTO audit_events(actor_id,action,object_type,object_key,before_data,after_data)
        VALUES(#{actor},'season.switched','season',CAST(#{next} AS CHAR),
               JSON_OBJECT('seasonId',#{previous}),JSON_OBJECT('seasonId',#{next},'name',#{name}))
        """)
    void audit(long actor, Long previous, long next, String name);
}
