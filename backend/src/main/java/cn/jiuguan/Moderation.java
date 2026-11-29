package cn.jiuguan;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.time.*;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1")
class Moderation {
    private final JdbcClient db;
    private final Accounts accounts;

    Moderation(JdbcClient db,Accounts accounts) {
        this.db=db;
        this.accounts=accounts;
    }

    record Submit(@NotBlank @Size(max=2000) String description) {}
    record Transition(@NotNull @Pattern(regexp="investigating|resolved|dismissed") String status,
                      @Size(max=2000) String resolution) {}
    record Opened(String id) {}
    record Case(String id,String kind,String status,String targetType,String targetId,String targetTitle,
                String reporter,String description,String resolution,Instant createdAt,Instant resolvedAt) {}
    private record Current(String status,String resolution) {}

    private static final String CASE_QUERY="""
        SELECT m.id,m.kind,m.status,IF(m.event_id IS NULL,'car','event') target_type,
               COALESCE(m.event_id,m.car_id) target_id,COALESCE(e.title,c.title) target_title,
               u.display_name,m.description,m.resolution,m.created_at,m.resolved_at
        FROM moderation_cases m JOIN app_users u ON u.id=m.reporter_id
        LEFT JOIN events e ON e.id=m.event_id LEFT JOIN car_sessions c ON c.id=m.car_id
        """;

    @PostMapping("/events/{id}/appeals")
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    Opened appeal(@PathVariable long id,@RequestBody @Valid Submit input,
                  @RequestHeader(value="Authorization",required=false) String auth) {
        var actor=accounts.requireGameId(auth);
        String status=db.sql("SELECT status FROM events WHERE id=?").param(id).query(String.class).optional()
            .orElseThrow(()->problem(HttpStatus.NOT_FOUND,"赛事不存在"));
        if(!List.of("running","results_public","completed").contains(status))
            throw problem(HttpStatus.CONFLICT,"赛事开始录分后可提交成绩异议");
        boolean participant=db.sql("""
            SELECT EXISTS(SELECT 1 FROM event_draw_entries d JOIN event_registrations r ON r.id=d.registration_id
            JOIN event_draws draw ON draw.id=d.draw_id
            WHERE r.event_id=? AND r.user_id=? AND draw.status='published')
            """).params(id,actor.id()).query(Boolean.class).single();
        if(!participant) throw problem(HttpStatus.FORBIDDEN,"仅本场参赛者可提交成绩异议");
        return submit(actor.id(),id,"event","result_appeal",input.description());
    }

    @PostMapping("/cars/{id}/reports")
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    Opened reportCar(@PathVariable long id,@RequestBody @Valid Submit input,
                     @RequestHeader(value="Authorization",required=false) String auth) {
        long actor=accounts.requirePlayer(auth).id();
        db.sql("SELECT id FROM car_sessions WHERE id=?").param(id).query(Long.class).optional()
            .orElseThrow(()->problem(HttpStatus.NOT_FOUND,"车队不存在"));
        return submit(actor,id,"car","content_report",input.description());
    }

    @GetMapping("/me/cases")
    List<Case> mine(@RequestHeader(value="Authorization",required=false) String auth) {
        long actor=accounts.requirePlayer(auth).id();
        return query(CASE_QUERY+" WHERE m.reporter_id=? ORDER BY m.id DESC LIMIT 100",actor);
    }

    @GetMapping("/admin/cases")
    List<Case> queue(@RequestHeader(value="Authorization",required=false) String auth,
                     @RequestParam(defaultValue="") String status,@RequestParam(defaultValue="") String kind) {
        accounts.requireAdministrator(auth);
        if (!List.of("","pending","investigating","resolved","dismissed").contains(status)
            || !List.of("","content_report","result_appeal").contains(kind))
            throw problem(HttpStatus.BAD_REQUEST,"筛选条件无效");
        return query(CASE_QUERY+"""
            WHERE (m.event_id IS NOT NULL OR m.car_id IS NOT NULL)
              AND (?='' OR m.status=?) AND (?='' OR m.kind=?)
            ORDER BY (m.status IN ('pending','investigating')) DESC,m.id DESC LIMIT 100
            """,status,status,kind,kind);
    }

    @PutMapping("/admin/cases/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    void transition(@PathVariable long id,@RequestBody @Valid Transition input,
                    @RequestHeader(value="Authorization",required=false) String auth) {
        long admin=accounts.requireAdministrator(auth).id();
        Current current=db.sql("SELECT status,resolution FROM moderation_cases WHERE id=? FOR UPDATE").param(id)
            .query((rs,row)->new Current(rs.getString(1),rs.getString(2))).optional()
            .orElseThrow(()->problem(HttpStatus.NOT_FOUND,"工单不存在"));
        String next=input.status();
        String resolution=input.resolution()==null?null:input.resolution().strip();
        boolean terminal=List.of("resolved","dismissed").contains(next);
        if(terminal&&(resolution==null||resolution.isBlank())) throw problem(HttpStatus.BAD_REQUEST,"请填写处理结论");
        if(current.status().equals(next)&&(!terminal||java.util.Objects.equals(current.resolution(),resolution))) return;
        if(List.of("resolved","dismissed").contains(current.status())) throw problem(HttpStatus.CONFLICT,"该记录已结案");
        if(terminal) {
            db.sql("""
                UPDATE moderation_cases SET status=?,resolved_by=?,resolution=?,resolved_at=UTC_TIMESTAMP(6) WHERE id=?
                """).params(next,admin,resolution,id).update();
        } else db.sql("UPDATE moderation_cases SET status=? WHERE id=?").params(next,id).update();
        db.sql("""
            INSERT INTO audit_events(actor_id,action,object_type,object_key,reason,before_data,after_data)
            VALUES (?,'moderation.case_updated','moderation_case',?,?,JSON_OBJECT('status',?),JSON_OBJECT('status',?))
            """).param(admin).param(Long.toString(id)).param(3,terminal?resolution:null,java.sql.Types.VARCHAR)
            .param(4,current.status()).param(5,next).update();
    }

    private Opened submit(long actor,long target,String type,String kind,String description) {
        db.sql("SELECT id FROM app_users WHERE id=? FOR UPDATE").param(actor).query(Long.class).single();
        String column=type.equals("event")?"event_id":"car_id";
        boolean active=db.sql("SELECT EXISTS(SELECT 1 FROM moderation_cases WHERE reporter_id=? AND "+column+
            "=? AND kind=? AND status IN ('pending','investigating'))").params(actor,target,kind).query(Boolean.class).single();
        if(active) throw problem(HttpStatus.CONFLICT,"已有未结案记录，可在我的反馈中查看");
        long id=Ids.insert(db.sql("INSERT INTO moderation_cases(reporter_id,"+column+",kind,description) VALUES (?,?,?,?)")
            .params(actor,target,kind,description.strip()));
        return new Opened(Long.toString(id));
    }

    private List<Case> query(String sql,Object... parameters) {
        return db.sql(sql).params(parameters).query((rs,row)->{
            LocalDateTime resolved=rs.getObject(11,LocalDateTime.class);
            return new Case(rs.getString(1),rs.getString(2),rs.getString(3),rs.getString(4),rs.getString(5),rs.getString(6),
                rs.getString(7),rs.getString(8),rs.getString(9),rs.getObject(10,LocalDateTime.class).toInstant(ZoneOffset.UTC),
                resolved==null?null:resolved.toInstant(ZoneOffset.UTC));
        }).list();
    }

    private static ResponseStatusException problem(HttpStatus status,String message) {
        return new ResponseStatusException(status,message);
    }
}
