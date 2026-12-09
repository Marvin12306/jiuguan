package cn.jiuguan;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.time.ZoneId;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/cars")
class Cars {
    private static final ZoneId BEIJING=ZoneId.of("Asia/Shanghai");
    /** 酒馆战棋固定 8 人一局：只有满 8 人的锁车车队才登记成绩，这里的 8 是赛制规则而非可配置容量。 */
    private static final String COMPLETE_SCORECARD="COUNT(*)=8 AND COUNT(DISTINCT p.`rank`)=8";
    private final JdbcClient db;
    private final Accounts accounts;

    private final PlayerStatistics statistics;

    private final EventScoreSocket socket;

    Cars(JdbcClient db, Accounts accounts, PlayerStatistics statistics, EventScoreSocket socket) {
        this.db = db;
        this.accounts = accounts;
        this.statistics = statistics;
        this.socket = socket;
    }

    record Create(@Size(max=160) String title, @Size(max=4000) String notes,
                  @Pattern(regexp="any|preferred|off") String voicePreference,
                  Instant startsAt, @Min(2) @Max(8) Integer capacity) {}
    record Car(String id, String captainId, String title, String notes, String voicePreference,
               Instant startsAt, int capacity, String status, int memberCount) {}
    record Round(String id, int number, String status) {}
    record Member(String id, String displayName) {}
    record Score(String playerId, String displayName, Integer rank, Integer points, boolean leaving) {}
    record Detail(Car car, List<Member> members, Round currentRound, List<Score> scores, boolean scoringEnabled,
                  Map<String, PlayerStatistics.Badges> achievementBadges, boolean automaticallyDisbanded, Instant autoConfirmAt, boolean autoConfirmedAndDisbanded) {}
    record Report(@NotNull @Min(1) @Max(8) Integer rank) {}
    record Recruitment(@NotNull Boolean locked) {}
    record Invite(@NotBlank @Size(max=100) String gameId) {}
    record Invitation(String id,String carId,String carTitle,String inviter,String invitee,String status,Instant startsAt) {}
    private record PendingInvite(long carId,long invitee,String status) {}
    record History(int roundNo, String playerId, String displayName, int rank, int points) {}
    private record Locked(long captainId, int capacity, String status) {}
    private record Current(long id, int number, String status) {}

    private static final String CAR_QUERY = """
        SELECT c.id,c.captain_id,c.title,c.notes,c.voice_preference,c.starts_at,c.capacity,c.status,
               (SELECT COUNT(*) FROM car_members m WHERE m.car_id=c.id AND m.left_at IS NULL) member_count
        FROM car_sessions c
        """;
    private static final String IDLE_RECRUITMENT = """
        c.status='recruiting' AND c.recruitment_activity_at<=UTC_TIMESTAMP(6)-INTERVAL 30 MINUTE
        AND (SELECT COUNT(*) FROM car_members m WHERE m.car_id=c.id AND m.active_user_id IS NOT NULL)<c.capacity
        """;

    @GetMapping
    List<Car> list() {
        return db.sql(CAR_QUERY + " WHERE c.status='recruiting' ORDER BY COALESCE(c.starts_at,c.created_at),c.id LIMIT 100")
            .query(Cars::mapCar).list();
    }

    @GetMapping("/mine/locked")
    List<Car> myLockedCars(@RequestHeader(value="Authorization", required=false) String authorization) {
        long player=accounts.requirePlayer(authorization).id();
        return db.sql(CAR_QUERY+"""
            WHERE c.status='locked' AND EXISTS(
                SELECT 1 FROM car_members m WHERE m.car_id=c.id AND m.active_user_id=?
            )
            ORDER BY c.created_at DESC,c.id DESC LIMIT 100
            """).param(player).query(Cars::mapCar).list();
    }

    @GetMapping("/mine/active")
    List<Car> myActiveCars(@RequestHeader(value="Authorization", required=false) String authorization) {
        long player=accounts.requirePlayer(authorization).id();
        return db.sql(CAR_QUERY+"""
            WHERE c.status IN ('recruiting','locked') AND (c.captain_id=? OR EXISTS(
                SELECT 1 FROM car_members m WHERE m.car_id=c.id AND m.active_user_id=?
            ))
            ORDER BY c.created_at DESC,c.id DESC LIMIT 100
            """).params(player,player).query(Cars::mapCar).list();
    }

    record RefreshVersion(String revision, String status) {}

    @GetMapping("/{id}/refresh-version")
    RefreshVersion refreshVersion(@PathVariable long id) {
        return db.sql("""
            SELECT COALESCE((SELECT a.id FROM audit_events a WHERE a.car_id=c.id ORDER BY a.id DESC LIMIT 1),0),
                   c.status
            FROM car_sessions c WHERE c.id=?
            """).param(id).query((rs,row)->new RefreshVersion(rs.getString(1),rs.getString(2))).optional()
            .orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND,"车队不存在"));
    }

    @GetMapping("/{id}")
    @Transactional(readOnly=true)
    Detail detail(@PathVariable long id, @RequestHeader(value="Authorization", required=false) String authorization) {
        var car = db.sql(CAR_QUERY+" WHERE c.id=?").param(id).query(Cars::mapCar).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "车队不存在"));
        var members = db.sql("""
            SELECT CAST(u.id AS CHAR),u.display_name FROM car_members m JOIN app_users u ON u.id=m.user_id
            WHERE m.car_id=? AND m.left_at IS NULL ORDER BY m.id
            """).param(id).query((rs, row) -> new Member(rs.getString(1), rs.getString(2))).list();
        Current current = current(id);
        boolean canReadDraft = authorization != null && activeMember(id, accounts.requirePlayer(authorization).id());
        boolean scoringEnabled = car.status().equals("locked") && (members.size()==8
            || current.status().equals("open") && pendingDepartures(current));
        List<Score> scores = current.status().equals("confirmed") || (scoringEnabled && canReadDraft)
            ? db.sql("""
                SELECT CAST(u.id AS CHAR),u.display_name,p.`rank`,p.points,m.left_at IS NOT NULL FROM car_round_players p
                JOIN app_users u ON u.id=p.user_id JOIN car_members m ON m.id=p.membership_id WHERE p.round_id=? AND p.excluded_at IS NULL ORDER BY p.membership_id
                """).param(current.id()).query((rs, row) -> new Score(rs.getString(1), rs.getString(2),
                    rs.getObject(3,Integer.class), current.status().equals("confirmed") ? rs.getObject(4,Integer.class) : null,rs.getBoolean(5))).list()
            : List.of();
        boolean automaticallyDisbanded = car.status().equals("disbanded") && db.sql("""
            SELECT EXISTS(SELECT 1 FROM audit_events WHERE car_id=? AND action='car.idle_disbanded')
            """).param(id).query(Boolean.class).single();
        Instant autoConfirmAt=scoringEnabled && canReadDraft && current.status().equals("open")
            ? scorecardDeadline(current.id()) : null;
        boolean autoConfirmedAndDisbanded=car.status().equals("disbanded") && current.status().equals("confirmed")
            && db.sql("SELECT automatically_confirmed FROM car_rounds WHERE id=?").param(current.id()).query(Boolean.class).single();
        return new Detail(car, members, view(current), scores, scoringEnabled,
            statistics.publicBadges(members.stream().map(Member::id).toList(), false), automaticallyDisbanded, autoConfirmAt, autoConfirmedAndDisbanded);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    Detail create(@RequestBody @Valid Create input, @RequestHeader(value="Authorization", required=false) String authorization) {
        var actor = accounts.requireGameId(authorization);
        lockPlayer(actor.id());
        requireNoOtherActiveCar(actor.id(),0);
        Instant now=Instant.now();
        long number=reserveDailyNumber(now);
        String title=input.title()==null?"":input.title().strip();
        if(title.isEmpty()) title="车"+number;
        long id = Ids.insert(db.sql("""
            INSERT INTO car_sessions(captain_id,title,notes,voice_preference,starts_at,capacity,created_at) VALUES (?,?,?,?,?,?,?)
            """).params(actor.id(),title, input.notes()==null?"":input.notes().strip(),
                input.voicePreference()==null?"any":input.voicePreference())
                .param(5,input.startsAt()==null?null:LocalDateTime.ofInstant(input.startsAt(), ZoneOffset.UTC),java.sql.Types.TIMESTAMP)
                .param(6,input.capacity()==null?8:input.capacity()).param(7,LocalDateTime.ofInstant(now,ZoneOffset.UTC)));
        addMember(id, actor.id());
        startRound(id, 1);
        audit(id,actor.id(),"car.created");
        return detail(id, authorization);
    }

    private long reserveDailyNumber(Instant now) {
        var day=now.atZone(BEIJING).toLocalDate();
        var start=day.atStartOfDay(BEIJING).withZoneSameInstant(ZoneOffset.UTC).toLocalDateTime();
        var end=day.plusDays(1).atStartOfDay(BEIJING).withZoneSameInstant(ZoneOffset.UTC).toLocalDateTime();
        long existing=db.sql("SELECT COUNT(*) FROM car_sessions WHERE created_at>=? AND created_at<?")
            .params(start,end).query(Long.class).single();
        // 一条语句同时覆盖「当天首次建行」和「已有行自增」：唯一键上的行锁保证并发发车各拿一个号，
        // LAST_INSERT_ID(expr) 保证取回的是本次语句写入的值，不会像先 UPDATE 再 SELECT 那样读到别人的号。
        // 种子必须是 existing+1 而不是 existing：car_daily_sequences 有 CHECK (last_number > 0)，
        // 当天还没有车队时 existing 为 0，直接写 0 会被约束拒绝。
        db.sql("""
            INSERT INTO car_daily_sequences(car_date,last_number) VALUES (?,LAST_INSERT_ID(?))
            ON DUPLICATE KEY UPDATE last_number=LAST_INSERT_ID(last_number+1)
            """).params(day,existing+1).update();
        return db.sql("SELECT LAST_INSERT_ID()").query(Long.class).single();
    }

    @PostMapping("/{id}/join")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    void join(@PathVariable long id, @RequestHeader(value="Authorization", required=false) String authorization) {
        var actor = accounts.requireGameId(authorization);
        var car = lock(id);
        joinLocked(id,actor,car);
        db.sql("""
            UPDATE car_invitations SET status='accepted',resolved_at=UTC_TIMESTAMP(6)
            WHERE car_id=? AND pending_invitee_id=?
            """).params(id,actor.id()).update();
    }

    private void joinLocked(long id,Accounts.Player actor,Locked car) {
        if (activeMember(id,actor.id())) return;
        if (!car.status().equals("recruiting")) throw conflict("当前车队未开放招募");
        long count = db.sql("SELECT COUNT(*) FROM car_members WHERE car_id=? AND left_at IS NULL")
            .param(id).query(Long.class).single();
        if (count>=car.capacity()) throw conflict("车队已满");
        lockPlayer(actor.id());
        requireNoOtherActiveCar(actor.id(),id);
        long membership = addMember(id,actor.id());
        var current = current(id);
        if (current.status().equals("open")) {
            db.sql("""
                INSERT INTO car_round_players(round_id,car_id,membership_id,user_id,game_id_snapshot) VALUES (?,?,?,?,?)
                ON DUPLICATE KEY UPDATE membership_id=?,game_id_snapshot=?,excluded_at=NULL,
                    `rank`=NULL,reported_by=NULL,reported_at=NULL,screenshot_file_id=NULL
                """).params(current.id(),id,membership,actor.id(),actor.gameId(),membership,actor.gameId()).update();
        }
        audit(id,actor.id(),"car.joined");
    }

    @PostMapping("/{id}/invitations")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    void invite(@PathVariable long id,@RequestBody @Valid Invite input,
                @RequestHeader(value="Authorization",required=false) String auth) {
        var actor=accounts.requireGameId(auth);
        var car=lock(id);
        requireCaptain(car,actor.id());
        if(!car.status().equals("recruiting")) throw conflict("请先开放招募再邀请");
        String gameId=Accounts.validateGameId(input.gameId());
        long invitee=db.sql("SELECT id FROM app_users WHERE active_game_id=LOWER(?) AND status='active'")
            .param(gameId).query(Long.class).optional()
            .orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND,"未找到该战网 ID 对应的玩家"));
        if(activeMember(id,invitee)) throw conflict("该玩家已在车队中");
        if(db.sql("SELECT EXISTS(SELECT 1 FROM car_invitations WHERE car_id=? AND pending_invitee_id=?)")
            .params(id,invitee).query(Boolean.class).single()) return;
        long invitation=Ids.insert(db.sql("INSERT INTO car_invitations(car_id,inviter_id,invitee_id) VALUES (?,?,?)")
            .params(id,actor.id(),invitee));
        audit(id,actor.id(),"car.invited",Long.toString(invitation));
    }

    @GetMapping("/invitations/mine")
    List<Invitation> inbox(@RequestHeader(value="Authorization",required=false) String auth) {
        return invitations("i.invitee_id",accounts.requirePlayer(auth).id());
    }

    @GetMapping("/{id}/invitations")
    @Transactional(readOnly=true)
    List<Invitation> sent(@PathVariable long id,@RequestHeader(value="Authorization",required=false) String auth) {
        long actor=accounts.requirePlayer(auth).id();
        long captain=db.sql("SELECT captain_id FROM car_sessions WHERE id=?").param(id).query(Long.class).optional()
            .orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND,"车队不存在"));
        if(captain!=actor) throw forbidden("仅队长可查看邀请记录");
        return invitations("i.car_id",id);
    }

    @PostMapping("/invitations/{inviteId}/{decision:accept|decline}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    void respond(@PathVariable long inviteId,@PathVariable String decision,
                 @RequestHeader(value="Authorization",required=false) String auth) {
        var actor=accounts.requirePlayer(auth);
        PendingInvite invitation=db.sql("SELECT car_id,invitee_id,status FROM car_invitations WHERE id=?")
            .param(inviteId).query((rs,row)->new PendingInvite(rs.getLong(1),rs.getLong(2),rs.getString(3))).optional()
            .orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND,"邀请不存在"));
        if(invitation.invitee()!=actor.id()) throw forbidden("仅受邀玩家可处理");
        var car=lock(invitation.carId());
        String current=db.sql("SELECT status FROM car_invitations WHERE id=?").param(inviteId).query(String.class).single();
        boolean accept=decision.equals("accept");
        String desired=accept?"accepted":"declined";
        if(current.equals(desired)) return;
        if(!current.equals("pending")) throw conflict("邀请已经处理或失效");
        if(accept) {
            if(actor.gameId()==null) throw forbidden("请先登记国服游戏 ID");
            joinLocked(invitation.carId(),actor,car);
        }
        db.sql("UPDATE car_invitations SET status=?,resolved_at=UTC_TIMESTAMP(6) WHERE id=?")
            .params(desired,inviteId).update();
        audit(invitation.carId(),actor.id(),"car.invitation_"+desired,Long.toString(inviteId));
    }

    private List<Invitation> invitations(String column,long value) {
        return db.sql("""
            SELECT i.id,i.car_id,c.title,s.display_name,r.display_name,i.status,c.starts_at
            FROM car_invitations i JOIN car_sessions c ON c.id=i.car_id
            JOIN app_users s ON s.id=i.inviter_id JOIN app_users r ON r.id=i.invitee_id
            WHERE """+" "+column+"=? ORDER BY i.id DESC LIMIT 100").param(value)
            .query((rs,row)->new Invitation(rs.getString(1),rs.getString(2),rs.getString(3),rs.getString(4),
                rs.getString(5),rs.getString(6),utcInstant(rs.getObject(7,LocalDateTime.class)))).list();
    }

    @PutMapping("/{id}/recruitment")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    void recruitment(@PathVariable long id, @RequestBody @Valid Recruitment input,
                     @RequestHeader(value="Authorization", required=false) String authorization) {
        var actor = accounts.requireGameId(authorization);
        var car=lock(id);
        requireCaptain(car,actor.id());
        if (!input.locked() && pendingDepartures(current(id)))
            throw conflict("有成员将在本局后下车，请先确认本局成绩");
        if (!input.locked() && car.status().equals("locked") && !canReopen(id))
            throw conflict("车队中有成员已在其他进行中的车队，请先协调退出后再开放招募");
        String status = input.locked() ? "locked" : "recruiting";
        db.sql("""
            UPDATE car_sessions SET recruitment_activity_at=
                CASE WHEN status='locked' AND ?='recruiting' THEN UTC_TIMESTAMP(6) ELSE recruitment_activity_at END,
                status=? WHERE id=?
            """).params(status,status,id).update();
        audit(id,actor.id(),input.locked()?"car.locked":"car.reopened");
    }

    @DeleteMapping("/{id}/members/{playerId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    void remove(@PathVariable long id, @PathVariable long playerId,
                @RequestHeader(value="Authorization", required=false) String authorization) {
        var actor = accounts.requireGameId(authorization);
        var car = lock(id);
        if (actor.id()!=playerId) requireCaptain(car,actor.id());
        requireActive(car);
        if (playerId==car.captainId()) throw conflict("队长请确认本局后解散车队");
        boolean voluntary = actor.id()==playerId;
        var current = current(id);
        boolean scoringMember=current.status().equals("open") && scoringEnabled(id,car) && activeMember(id,playerId);
        boolean retainScore=voluntary && scoringMember;
        if (scoringMember) {
            if (!voluntary && pendingDepartures(current))
                throw conflict("有成员将在本局后下车，请先确认本局成绩");
            if (retainScore) {
                boolean reported=db.sql("""
                    SELECT EXISTS(SELECT 1 FROM car_round_players WHERE round_id=? AND user_id=?
                        AND excluded_at IS NULL AND `rank` IS NOT NULL)
                    """).params(current.id(),playerId).query(Boolean.class).single();
                if (!reported) throw conflict("请先登记自己的本局名次再下车");
                db.sql("""
                    UPDATE car_round_players SET leave_requested_at=COALESCE(leave_requested_at,UTC_TIMESTAMP(6))
                    WHERE round_id=? AND user_id=?
                    """).params(current.id(),playerId).update();
            }
        }
        int changed = db.sql("""
            UPDATE car_members SET left_at=UTC_TIMESTAMP(6),removal_kind=?,removed_by=?
            WHERE car_id=? AND user_id=? AND left_at IS NULL
            """).params(voluntary?"voluntary":"removed",actor.id(),id,playerId).update();
        if (changed==0) return;
        markRecruitmentActivity(id);
        if (current.status().equals("open") && !retainScore) {
            db.sql("UPDATE car_round_players SET excluded_at=UTC_TIMESTAMP(6) WHERE round_id=? AND user_id=?")
                .params(current.id(),playerId).update();
        }
        if (car.status().equals("locked") && !retainScore && canReopen(id))
            db.sql("UPDATE car_sessions SET status='recruiting' WHERE id=?").param(id).update();
        audit(id,actor.id(),voluntary?"car.left":"car.member_removed",Long.toString(playerId));
    }

    @PutMapping("/{id}/rounds/{roundId}/players/{playerId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    void report(@PathVariable long id, @PathVariable long roundId, @PathVariable long playerId,
                @RequestBody @Valid Report input, @RequestHeader(value="Authorization", required=false) String authorization) {
        var actor = requireOpenScorecard(id,roundId,authorization);
        boolean occupied=db.sql("""
            SELECT EXISTS(SELECT 1 FROM car_round_players
                WHERE round_id=? AND excluded_at IS NULL AND `rank`=? AND user_id<>?)
            """).params(roundId,input.rank(),playerId).query(Boolean.class).single();
        if (occupied) throw conflict("该名次已被其他玩家登记，请刷新成绩后选择空余名次");
        int updated = db.sql("""
            INSERT INTO audit_events(actor_id,action,object_type,object_key,car_id,before_data,after_data)
            SELECT ?,'car.rank_reported','car_round_player',CONCAT(round_id,':',user_id),car_id,
                   JSON_OBJECT('rank',`rank`),JSON_OBJECT('rank',?)
            FROM car_round_players WHERE round_id=? AND user_id=? AND excluded_at IS NULL
            """).params(actor.id(),input.rank(),roundId,playerId).update();
        if (updated==0) throw new ResponseStatusException(HttpStatus.NOT_FOUND,"该玩家不在本局有效名单");
        db.sql("""
            UPDATE car_round_players SET reported_at=IF(`rank` <=> ?,reported_at,UTC_TIMESTAMP(6)),reported_by=?,`rank`=?
            WHERE round_id=? AND user_id=?
            """).params(input.rank(),actor.id(),input.rank(),roundId,playerId).update();
        socket.changedAfterCommit("cars",id);
    }

    @DeleteMapping("/{id}/rounds/{roundId}/players/{playerId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    void clearRank(@PathVariable long id,@PathVariable long roundId,@PathVariable long playerId,
                   @RequestParam int rank,@RequestHeader(value="Authorization",required=false) String authorization) {
        var actor=requireOpenScorecard(id,roundId,authorization);
        int cleared=db.sql("""
            UPDATE car_round_players SET `rank`=NULL,reported_by=NULL,reported_at=NULL,screenshot_file_id=NULL
            WHERE round_id=? AND user_id=? AND excluded_at IS NULL AND `rank`=?
            """).params(roundId,playerId,rank).update();
        if (cleared==0) throw conflict("名次已变化，请刷新后重试");
        db.sql("""
            INSERT INTO audit_events(actor_id,action,object_type,object_key,car_id,before_data,after_data)
            VALUES (?,'car.rank_cleared','car_round_player',CONCAT(?,':',?),?,JSON_OBJECT('rank',?),JSON_OBJECT('rank',NULL))
            """).params(actor.id(),roundId,playerId,id,rank).update();
        socket.changedAfterCommit("cars",id);
    }

    private Accounts.Player requireOpenScorecard(long id,long roundId,String authorization) {
        var actor = accounts.requireGameId(authorization);
        var car = lock(id);
        requireActive(car);
        if (!activeMember(id,actor.id())) throw forbidden("仅车队成员可登记成绩");
        var current = current(id);
        if (current.id()!=roundId || !current.status().equals("open")) throw conflict("该局已锁定或已推进");
        if (!scoringEnabled(id,car)) throw conflict("满 8 人并锁车后可登记成绩");
        return actor;
    }

    @PostMapping("/{id}/rounds/{roundId}/confirm")
    @Transactional
    Round confirm(@PathVariable long id, @PathVariable long roundId,
                  @RequestHeader(value="Authorization", required=false) String authorization) {
        var actor = accounts.requireGameId(authorization);
        var car = lock(id);
        requireCaptain(car,actor.id());
        var current = current(id);
        if (current.id()!=roundId) throw conflict("该局已推进");
        if (current.status().equals("confirmed")) return view(current);
        if (!scoringEnabled(id,car)) throw conflict("满 8 人并锁车后可确认成绩");
        if (scorecardDeadline(roundId)==null) throw conflict("请先登记全员名次，并处理重复名次");
        markRoundConfirmed(roundId,actor.id());
        applyRoundDepartures(roundId);
        if (pendingDepartures(current)) {
            markRecruitmentActivity(id);
            if (canReopen(id)) {
                db.sql("UPDATE car_sessions SET status='recruiting' WHERE id=?").param(id).update();
                audit(id,actor.id(),"car.reopened");
            }
        }
        audit(id,actor.id(),"car.round_confirmed",Long.toString(roundId));
        return view(new Current(roundId,current.number(),"confirmed"));
    }

    private Instant scorecardDeadline(long roundId) {
        return db.sql("""
            SELECT MAX(p.reported_at) + INTERVAL 15 MINUTE
            FROM car_round_players p WHERE p.round_id=? AND p.excluded_at IS NULL HAVING %s
            """.formatted(COMPLETE_SCORECARD)).param(roundId)
            .query((rs,row)->utcInstant(rs.getObject(1,LocalDateTime.class))).optional().orElse(null);
    }

    List<Long> carsDueForAutoConfirmation() {
        return db.sql("""
            SELECT c.id FROM car_sessions c
            JOIN car_rounds r ON r.open_car_id=c.id
            JOIN car_round_players p ON p.round_id=r.id AND p.excluded_at IS NULL
            WHERE c.status='locked' AND c.capacity=8
            GROUP BY c.id,r.id
            HAVING %s AND MAX(p.reported_at)<=UTC_TIMESTAMP(6)-INTERVAL 15 MINUTE
            ORDER BY MAX(p.reported_at),c.id LIMIT 100
            """.formatted(COMPLETE_SCORECARD)).query(Long.class).list();
    }

    @Transactional
    void autoConfirmAndDisband(long id) {
        var car=lock(id);
        if (!scoringEnabled(id,car)) return;
        var current=current(id);
        if (!current.status().equals("open")) return;
        Instant deadline=scorecardDeadline(current.id());
        if (deadline==null || deadline.isAfter(Instant.now())) return;
        markRoundConfirmed(current.id(),null);
        applyRoundDepartures(current.id());
        close(id,new Current(current.id(),current.number(),"confirmed"),"disbanded");
        db.sql("""
            INSERT INTO audit_events(car_id,action,object_type,object_key,reason)
            VALUES (?,'car.round_auto_confirmed','car_round',?,'全员名次登记完成后 15 分钟未确认，系统确认成绩并解散车队')
            """).params(id,Long.toString(current.id())).update();
    }

    private void markRoundConfirmed(long roundId,Long actor) {
        db.sql("""
            UPDATE car_rounds SET status='confirmed',confirmed_by=?,confirmed_at=UTC_TIMESTAMP(6),automatically_confirmed=?
            WHERE id=?
            """).param(1,actor,java.sql.Types.BIGINT).param(2,actor==null).param(3,roundId).update();
    }

    private int applyRoundDepartures(long roundId) {
        return db.sql("""
            UPDATE car_members m JOIN car_round_players p ON p.membership_id=m.id
            SET m.left_at=UTC_TIMESTAMP(6),m.removal_kind='voluntary',m.removed_by=m.user_id
            WHERE p.round_id=? AND p.leave_requested_at IS NOT NULL AND m.left_at IS NULL
            """).param(roundId).update();
    }

    @PostMapping("/{id}/rounds/{roundId}/next")
    @Transactional
    Round next(@PathVariable long id, @PathVariable long roundId,
               @RequestHeader(value="Authorization", required=false) String authorization) {
        var actor = accounts.requireGameId(authorization);
        var car = lock(id);
        requireCaptain(car,actor.id());
        var current = current(id);
        if (current.status().equals("open") && current.number()>1) {
            boolean previous = db.sql("SELECT EXISTS(SELECT 1 FROM car_rounds WHERE id=? AND car_id=? AND round_no=? AND status='confirmed')")
                .params(roundId,id,current.number()-1).query(Boolean.class).single();
            if (previous) return view(current);
        }
        if (current.id()!=roundId || !current.status().equals("confirmed")) throw conflict("请先确认当前局");
        if (!scoringEnabled(id,car)) throw conflict("请满 8 人并锁车后再开启报分局");
        var next = startRound(id,current.number()+1);
        audit(id,actor.id(),"car.round_started",Long.toString(next.id()));
        return view(next);
    }

    @PostMapping("/{id}/rounds/{roundId}/disband")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    void disband(@PathVariable long id, @PathVariable long roundId,
                 @RequestHeader(value="Authorization", required=false) String authorization) {
        var actor = accounts.requireGameId(authorization);
        var car = lock(id);
        if (car.captainId()!=actor.id()) throw forbidden("仅队长可执行");
        var current = current(id);
        if (current.id()!=roundId) throw conflict("该局已推进");
        if (car.status().equals("disbanded")) return;
        requireActive(car);
        if (current.status().equals("open") && scoringEnabled(id,car)) {
            if (scorecardDeadline(roundId)==null) throw conflict("请先登记全员名次，并处理重复名次");
            markRoundConfirmed(roundId,actor.id());
            applyRoundDepartures(roundId);
            audit(id,actor.id(),"car.round_confirmed",Long.toString(roundId));
            current=new Current(roundId,current.number(),"confirmed");
        }
        close(id,current,"disbanded");
        audit(id,actor.id(),"car.disbanded");
    }

    void cancelForModeration(long id, long actor, String reason) {
        var car=lock(id);
        if (car.status().equals("cancelled")) return;
        requireActive(car);
        close(id,current(id),"cancelled");
        db.sql("""
            INSERT INTO audit_events(actor_id,car_id,action,object_type,object_key,reason,before_data,after_data)
            VALUES (?,?,'car.moderation_cancelled','car',?,?,JSON_OBJECT('status',?),JSON_OBJECT('status','cancelled'))
            """).params(actor,id,Long.toString(id),reason,car.status()).update();
    }

    List<Long> idleRecruitingCars() {
        return db.sql("SELECT c.id FROM car_sessions c WHERE "+IDLE_RECRUITMENT
                +" ORDER BY c.recruitment_activity_at,c.id LIMIT 100").query(Long.class).list();
    }

    @Transactional
    void disbandIdleRecruitment(long id) {
        // Serialize with joins, departures and locking, then check again under the car lock.
        if (db.sql("SELECT id FROM car_sessions WHERE id=? FOR UPDATE").param(id)
                .query(Long.class).optional().isEmpty()) return;
        if (!db.sql("SELECT "+IDLE_RECRUITMENT+" FROM car_sessions c WHERE c.id=?")
                .param(id).query(Boolean.class).single()) return;
        close(id,current(id),"disbanded");
        db.sql("""
            INSERT INTO audit_events(car_id,action,object_type,object_key,reason)
            VALUES (?,'car.idle_disbanded','car',?,'招募未满且连续 30 分钟无成员变动')
            """).params(id,Long.toString(id)).update();
    }

    private void close(long id, Current current, String status) {
        if (current.status().equals("open")) {
            db.sql("UPDATE car_rounds SET status='void' WHERE id=?").param(current.id()).update();
        }
        db.sql("UPDATE car_sessions SET status=?,closed_at=UTC_TIMESTAMP(6) WHERE id=?").params(status,id).update();
        socket.changedAfterCommit("cars",id);
        db.sql("""
            UPDATE car_invitations SET status='expired',resolved_at=UTC_TIMESTAMP(6)
            WHERE car_id=? AND status='pending'
            """).param(id).update();
    }

    @GetMapping("/{id}/history")
    List<History> history(@PathVariable long id) {
        return db.sql("""
            SELECT h.round_no,CAST(h.user_id AS CHAR),u.display_name,h.`rank`,h.points
            FROM confirmed_car_history h JOIN app_users u ON u.id=h.user_id
            WHERE h.car_id=? ORDER BY h.round_no DESC,h.`rank` LIMIT 500
            """).param(id).query((rs,row)->new History(rs.getInt(1),rs.getString(2),rs.getString(3),rs.getInt(4),rs.getInt(5))).list();
    }

    private Locked lock(long id) {
        return db.sql("SELECT captain_id,capacity,status FROM car_sessions WHERE id=? FOR UPDATE").param(id)
            .query((rs,row)->new Locked(rs.getLong(1),rs.getInt(2),rs.getString(3))).optional()
            .orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND,"车队不存在"));
    }

    private static void requireCaptain(Locked car,long actor) {
        requireActive(car);
        if (car.captainId()!=actor) throw forbidden("仅队长可执行");
    }

    private static void requireActive(Locked car) {
        if (car.status().equals("disbanded") || car.status().equals("cancelled")) throw conflict("车队已结束");
    }

    private boolean pendingDepartures(Current round) {
        return round.status().equals("open") && db.sql("""
            SELECT EXISTS(SELECT 1 FROM car_round_players WHERE round_id=? AND leave_requested_at IS NOT NULL)
            """).param(round.id()).query(Boolean.class).single();
    }

    private boolean scoringEnabled(long id,Locked car) {
        if (!car.status().equals("locked")) return false;
        var round=current(id);
        return db.sql("SELECT COUNT(*) FROM car_members WHERE car_id=? AND left_at IS NULL")
            .param(id).query(Integer.class).single()==8 || round.status().equals("open") && pendingDepartures(round);
    }

    private boolean activeMember(long id,long player) {
        return db.sql("SELECT EXISTS(SELECT 1 FROM car_members WHERE car_id=? AND active_user_id=?)")
            .params(id,player).query(Boolean.class).single();
    }

    private void lockPlayer(long player) {
        db.sql("SELECT id FROM app_users WHERE id=? FOR UPDATE").param(player).query(Long.class).single();
    }

    private java.util.Optional<Long> otherActiveCar(long player,long exceptCar) {
        return db.sql("""
            SELECT c.id FROM car_members m JOIN car_sessions c ON c.id=m.car_id
            WHERE m.user_id=? AND m.left_at IS NULL AND c.id<>?
              AND (c.status='recruiting' OR (c.status='locked' AND c.capacity=8 AND 8=(
                  SELECT COUNT(*) FROM car_round_players p
                  WHERE p.round_id=(SELECT r.id FROM car_rounds r
                      WHERE r.car_id=c.id ORDER BY r.round_no DESC LIMIT 1)
                    AND p.excluded_at IS NULL
              )))
            ORDER BY (c.status='locked') DESC,c.id DESC LIMIT 1
            """).params(player,exceptCar).query(Long.class).optional();
    }

    private void requireNoOtherActiveCar(long player,long exceptCar) {
        otherActiveCar(player,exceptCar).ifPresent(car->{throw new RecruitingCarConflict(car);});
    }

    private boolean canReopen(long car) {
        var members=db.sql("SELECT user_id FROM car_members WHERE car_id=? AND left_at IS NULL ORDER BY user_id")
            .param(car).query(Long.class).list();
        members.forEach(this::lockPlayer);
        return members.stream().noneMatch(player->otherActiveCar(player,car).isPresent());
    }

    static final class RecruitingCarConflict extends ResponseStatusException {
        final String carId;

        RecruitingCarConflict(long car) {
            super(HttpStatus.CONFLICT,"你仍在其他车队，请先下车或结束原车队");
            this.carId=Long.toString(car);
        }
    }

    private long addMember(long id,long player) {
        long membership=Ids.insert(db.sql("INSERT INTO car_members(car_id,user_id) VALUES (?,?)").params(id,player));
        markRecruitmentActivity(id);
        return membership;
    }

    private void markRecruitmentActivity(long id) {
        db.sql("UPDATE car_sessions SET recruitment_activity_at=UTC_TIMESTAMP(6) WHERE id=?").param(id).update();
    }

    private Current startRound(long id,int number) {
        long round = Ids.insert(db.sql("INSERT INTO car_rounds(car_id,round_no) VALUES (?,?)").params(id,number));
        db.sql("""
            INSERT INTO car_round_players(round_id,car_id,membership_id,user_id,game_id_snapshot)
            SELECT ?,m.car_id,m.id,m.user_id,u.game_id FROM car_members m JOIN app_users u ON u.id=m.user_id
            WHERE m.car_id=? AND m.left_at IS NULL
            """).params(round,id).update();
        return new Current(round,number,"open");
    }

    private Current current(long id) {
        return db.sql("SELECT id,round_no,status FROM car_rounds WHERE car_id=? ORDER BY round_no DESC LIMIT 1")
            .param(id).query((rs,row)->new Current(rs.getLong(1),rs.getInt(2),rs.getString(3))).single();
    }

    private void audit(long car,long actor,String action) {
        audit(car,actor,action,Long.toString(car));
    }

    private void audit(long car,long actor,String action,String target) {
        db.sql("INSERT INTO audit_events(actor_id,action,object_type,object_key,car_id) VALUES (?,?,'car',?,?)")
            .params(actor,action,target,car).update();
        socket.changedAfterCommit("cars",car);
    }

    private static Round view(Current current) {
        return new Round(Long.toString(current.id()),current.number(),current.status());
    }

    private static Instant utcInstant(LocalDateTime time) {
        return time==null?null:time.toInstant(ZoneOffset.UTC);
    }

    private static Car mapCar(java.sql.ResultSet rs,int row) throws java.sql.SQLException {
        return new Car(rs.getString(1),rs.getString(2),rs.getString(3),rs.getString(4),rs.getString(5),
            utcInstant(rs.getObject(6,LocalDateTime.class)),rs.getInt(7),rs.getString(8),rs.getInt(9));
    }

    private static ResponseStatusException conflict(String reason) {
        return new ResponseStatusException(HttpStatus.CONFLICT,reason);
    }

    private static ResponseStatusException forbidden(String reason) {
        return new ResponseStatusException(HttpStatus.FORBIDDEN,reason);
    }
}
