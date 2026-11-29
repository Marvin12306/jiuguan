package cn.jiuguan;

import java.util.List;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/event-rule-templates")
class EventTemplates {
    private final JdbcClient db;

    EventTemplates(JdbcClient db) {
        this.db = db;
    }

    record Template(int id,String code,int version,String title,int regularGames,Integer advancePerTable,
                    String finalKind,Integer finalGames,Integer finalThreshold,boolean singleTable,String sourceUrl) {}

    @GetMapping
    List<Template> list() {
        return db.sql("""
            SELECT id,code,version,title,regular_games,advance_per_table,final_kind,final_games,
                   final_threshold,single_table,source_url FROM event_rule_templates ORDER BY id
            """).query((rs,row)->new Template(rs.getInt(1),rs.getString(2),rs.getInt(3),rs.getString(4),
                rs.getInt(5),rs.getObject(6,Integer.class),rs.getString(7),rs.getObject(8,Integer.class),
                rs.getObject(9,Integer.class),rs.getBoolean(10),rs.getString(11))).list();
    }
}
