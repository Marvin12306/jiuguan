package cn.jiuguan.mapper;

import cn.jiuguan.mapper.model.AdminAuditRow;
import cn.jiuguan.mapper.model.AdminDirectoryRow;
import cn.jiuguan.mapper.model.AdminOverviewRow;
import java.util.List;
import org.apache.ibatis.annotations.Param;

/**
 * 运营后台的三类只读查询：首页计数、管理目录、审计流水。
 *
 * <p>都是跨表聚合，没有对应的实体，所以是普通 Mapper，全部走 XML。
 */
public interface AdminMapper {

    /** 首页五个计数，一次查询取回。 */
    AdminOverviewRow selectOverview();

    /**
     * 管理目录分页。resource 只接受 players / cars / events，
     * 由 Service 先校验；多取一条用于判断还有没有下一页。
     */
    List<AdminDirectoryRow> selectDirectory(@Param("resource") String resource,
                                           @Param("status") String status,
                                           @Param("search") String search,
                                           @Param("login") String login,
                                           @Param("limit") int limit,
                                           @Param("offset") long offset);

    /** 审计流水分页，按记录 ID 倒序。多取一条用于判断还有没有下一页。 */
    List<AdminAuditRow> selectAuditPage(@Param("actions") List<String> actions,
                                        @Param("kind") String kind,
                                        @Param("action") String action,
                                        @Param("target") String target,
                                        @Param("search") String search,
                                        @Param("limit") int limit,
                                        @Param("offset") long offset);
}
