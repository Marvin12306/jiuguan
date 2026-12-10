package cn.jiuguan;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import cn.jiuguan.service.AccountService;

@RestController
@RequestMapping("/api/v1/event-rule-templates")
public class EventTemplates {
    private final JdbcClient db;
    private final AccountService accounts;
    private static final String SELECT="""
        SELECT id,code,version,title,regular_games,advance_per_table,final_kind,final_games,
               final_threshold,single_table,source_url,owner_id IS NOT NULL,check_threshold,team_mode,team_size,teammates_together,advance_by_team_score
        FROM event_rule_templates
        """;

    EventTemplates(JdbcClient db, AccountService accounts) {
        this.db=db;
        this.accounts=accounts;
    }

    public record Template(int id,String code,int version,String title,int regularGames,Integer advancePerTable,
                    String finalKind,Integer finalGames,Integer finalThreshold,boolean singleTable,String sourceUrl,
                    boolean custom,Integer checkThreshold,String teamMode,Integer teamSize,Boolean teammatesTogether,boolean advanceByTeamScore) {}
    record Create(@NotBlank @Size(max=160) String title,@NotNull Boolean singleTable,
                  @Min(1) @Max(20) Integer regularGames,@Min(1) @Max(7) Integer advancePerTable,
                  @NotNull @Pattern(regexp="fixed_games|points_threshold|check_bo5") String finalKind,
                  @Min(1) @Max(20) Integer finalGames,@Min(1) @Max(100) Integer finalThreshold,@Min(1) @Max(100) Integer checkThreshold,
                  @Pattern(regexp="individual|random|free") String teamMode,@Min(2) @Max(8) Integer teamSize,Boolean teammatesTogether,Boolean advanceByTeamScore) {}

    @GetMapping
    List<Template> list(@RequestHeader(value="Authorization",required=false) String auth) {
        long user=auth==null?0:accounts.requirePlayer(auth).id();
        return db.sql(SELECT+" WHERE owner_id IS NULL OR owner_id=? ORDER BY owner_id IS NOT NULL,id")
            .param(user).query(EventTemplates::map).list();
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    Template create(@RequestBody @Valid Create input,@RequestHeader(value="Authorization",required=false) String auth) {
        long owner=accounts.requireGameId(auth).id();
        String teamMode=input.teamMode()==null?"individual":input.teamMode();
        Integer teamSize=input.teamSize();
        if (teamMode.equals("individual") ? teamSize!=null : teamSize==null)
            throw invalid("请选择有效的参赛模式和每队人数");
        if (input.singleTable() && teamSize!=null && !List.of(2,4).contains(teamSize))
            throw invalid("8 人单桌赛只支持每队 2 人或 4 人");
        Boolean together=teamSize==null?null:Boolean.TRUE.equals(input.teammatesTogether());
        boolean teamAdvancement=teamSize!=null&&!input.singleTable()&&!Boolean.FALSE.equals(input.advanceByTeamScore());
        if(teamSize!=null&&!List.of(2,4).contains(teamSize))
            throw invalid("团队晋级采用 8 人桌，每队须为 2 人或 4 人");
        boolean check=input.finalKind().equals("check_bo5");
        boolean fixed=!input.finalKind().equals("points_threshold");
        Integer finalGames=check?Integer.valueOf(5):input.finalGames();
        Integer checkThreshold=check?(input.checkThreshold()==null?Integer.valueOf(16):input.checkThreshold()):null;
        if((fixed?finalGames==null:input.finalThreshold()==null)
            || !input.singleTable() && (input.regularGames()==null || input.advancePerTable()==null))
            throw invalid("请填写所选赛制需要的局数、晋级人数或决赛积分");
        if(!input.singleTable()&&!List.of(1,2,4).contains(input.advancePerTable()))
            throw invalid("当前八人决赛支持每桌前 1、2 或 4 名晋级");
        int regular=input.singleTable()?(fixed?finalGames:1):input.regularGames();
        Integer advance=input.singleTable()?null:input.advancePerTable();
        String storedKind=check?"fixed_games":input.finalKind();
        Integer storedGames=fixed?finalGames:null;
        Integer storedThreshold=fixed?null:input.finalThreshold();
        db.sql("SELECT id FROM app_users WHERE id=? FOR UPDATE").param(owner).query(Long.class).single();
        var duplicate=db.sql("""
            SELECT title FROM event_rule_templates
            WHERE (owner_id IS NULL OR owner_id=?) AND single_table=?
              AND (? OR (regular_games=? AND advance_per_table <=> ?))
              AND final_kind=? AND final_games <=> ? AND final_threshold <=> ? AND check_threshold <=> ?
              AND team_mode=? AND team_size <=> ? AND teammates_together <=> ? AND advance_by_team_score=?
            ORDER BY owner_id IS NOT NULL,id LIMIT 1
            """).param(owner).param(input.singleTable()).param(input.singleTable()).param(regular)
            .param(5,advance,java.sql.Types.SMALLINT).param(6,storedKind)
            .param(7,storedGames,java.sql.Types.SMALLINT).param(8,storedThreshold,java.sql.Types.SMALLINT)
            .param(9,checkThreshold,java.sql.Types.SMALLINT).param(10,teamMode).param(11,teamSize,java.sql.Types.SMALLINT).param(12,together,java.sql.Types.BOOLEAN).param(13,teamAdvancement).query(String.class).optional();
        if(duplicate.isPresent())
            throw new ResponseStatusException(HttpStatus.CONFLICT,"已存在该赛制 - "+duplicate.get());
        long id=Ids.insert(db.sql("""
            INSERT INTO event_rule_templates(code,version,title,regular_games,advance_per_table,final_kind,
                final_games,final_threshold,single_table,source_url,owner_id,check_threshold,team_mode,team_size,teammates_together,advance_by_team_score)
            VALUES (?,1,?,?,?,?,?,?,?,'',?,?,?,?,?,?)
            """).param("custom_"+UUID.randomUUID()).param(input.title().strip()).param(regular)
            .param(4,advance,java.sql.Types.SMALLINT)
            .param(5,storedKind).param(6,storedGames,java.sql.Types.SMALLINT)
            .param(7,storedThreshold,java.sql.Types.SMALLINT).param(8,input.singleTable()).param(9,owner).param(10,checkThreshold,java.sql.Types.SMALLINT)
            .param(11,teamMode).param(12,teamSize,java.sql.Types.SMALLINT).param(13,together,java.sql.Types.BOOLEAN).param(14,teamAdvancement));
        return allowed(id,owner);
    }

    public Template allowed(long id,long owner) {
        return db.sql(SELECT+" WHERE id=? AND (owner_id IS NULL OR owner_id=?)").params(id,owner)
            .query(EventTemplates::map).optional().orElseThrow(()->invalid("请选择有效赛制"));
    }

    public static boolean canReachTeamFinal(int players,int advance,int members) {
        while(players>8) {
            if(players%8!=0) return false;
            players=players/8*advance;
            if(players%members!=0) return false;
        }
        return players==8;
    }

    public static boolean canReachFinal(int size,int advance) {
        int count=size;
        while(count>8) {
            int tables=(count+7)/8;
            if(count/tables<=advance) return false;
            count=tables*advance;
        }
        return count==8;
    }

    private static Template map(ResultSet rs,int row) throws SQLException {
        return new Template(rs.getInt(1),rs.getString(2),rs.getInt(3),rs.getString(4),
            rs.getInt(5),rs.getObject(6,Integer.class),rs.getObject(13,Integer.class)==null?rs.getString(7):"check_bo5",rs.getObject(8,Integer.class),
            rs.getObject(9,Integer.class),rs.getBoolean(10),rs.getString(11),rs.getBoolean(12),rs.getObject(13,Integer.class),rs.getString(14),rs.getObject(15,Integer.class),rs.getObject(16,Boolean.class),rs.getBoolean(17));
    }

    private static ResponseStatusException invalid(String message) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST,message);
    }
}
