package cn.jiuguan;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.time.*;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

@RestController
@RequestMapping("/api/v1/events")
class Events {
    private final JdbcClient db;
    private final Accounts accounts;

    private final EventTemplates templates;

    private final PlayerStatistics statistics;

    private final EventTeams teams;

    private final EventScores scores;

    private final EventScoreSocket socket;

    Events(JdbcClient db, Accounts accounts, EventTemplates templates, PlayerStatistics statistics, EventTeams teams, EventScores scores, EventScoreSocket socket) {
        this.db = db;
        this.accounts = accounts;
        this.templates = templates;
        this.statistics = statistics;
        this.teams = teams;
        this.scores = scores;
        this.socket = socket;
    }

    record Create(@NotBlank @Size(max=160) String title, @NotNull @Min(8) @Max(256) Integer capacity,
                  Instant signupClosesAt, Instant startsAt, @NotNull @Min(1) Integer templateId,
                  @NotBlank @Size(max=8000) String instructions, @Min(0) Long initialFen,
                  Instant signupOpensAt, Boolean instantEvent) {}
    record Join(@Pattern(regexp="[1-9][0-9]{0,17}") String teamId, @Size(max=40) String teamName) {}
    record Event(String id,String organizerId,String organizer,String title,int capacity,int confirmed,int waiting,
                 Instant signupClosesAt,Instant startsAt,String status,String template,String instructions,long poolFen,
                 Instant signupOpensAt,String teamMode,Integer teamSize,Boolean teammatesTogether,boolean advanceByTeamScore,boolean instantEvent,String champion,ChampionTeam championTeam) {}
    record ChampionTeam(String name,List<String> members) {}
    record Seat(int number,String displayName,Boolean advanced,String playerId,boolean replacement,String teamName,boolean captain) {}
    record Table(int number,int advanceCount,List<Seat> seats) {}
    record DrawRound(int number,boolean complete,List<Table> tables) {}
    record Registrant(String displayName,String status,String playerId) {}
    record TeamStanding(int round,String name,long points,boolean advanced) {}
    record Detail(Event event,String myRegistration,String drawIssue,String cancellationReason,List<Table> tables,
                  List<DrawRound> rounds,List<Registrant> registrants,
                  Map<String, PlayerStatistics.Badges> achievementBadges,List<EventTeams.Team> teams,List<TeamStanding> teamStandings,boolean canEdit,String editVersion) {}
    record Registration(String status) {}
    record SponsorRequest(@NotNull @Min(1) @Max(100000000) Long amountFen,Boolean anonymous,
                          @Size(max=500) String note,@NotBlank @Size(max=100) String requestKey) {}
    record Sponsor(String id,String name,long amountFen,String status,String kind,boolean canConfirm,boolean canRefund) {}
    record Cancel(@NotBlank @Size(max=500) String reason) {}
    record Refund(@Size(max=500) String note) {}
    private record Locked(long organizer,int capacity,String status,boolean registrationOpen,boolean prizeClosed,
                          boolean registrationPending,String teamMode,Integer teamSize,boolean instantEvent) {}

    private static final String SUMMARY = """
        SELECT e.id,e.organizer_id,u.display_name,e.title,e.capacity,e.signup_closes_at,e.starts_at,e.status,
               t.title template,v.instructions,b.pool_fen,e.signup_opens_at,e.team_mode,e.team_size,e.teammates_together,e.advance_by_team_score,e.instant_event,
               (SELECT COUNT(*) FROM event_registrations r WHERE r.event_id=e.id AND r.status='confirmed') confirmed,
               (SELECT COUNT(*) FROM event_registrations r WHERE r.event_id=e.id AND r.status='waitlisted') waiting,
               winner.display_name AS champion, champion_team.name AS champion_team_name,
               CASE WHEN champion_team.id IS NOT NULL THEN (
                   SELECT JSON_ARRAYAGG(member.display_name)
                   FROM event_registrations teammate JOIN app_users member ON member.id=teammate.user_id
                   WHERE teammate.event_id=e.id AND teammate.team_id=champion_team.id AND teammate.status='confirmed'
               ) END AS champion_team_members
        FROM events e JOIN app_users u ON u.id=e.organizer_id JOIN event_rule_versions v ON v.id=e.active_rule_version_id
        JOIN event_rule_templates t ON t.id=v.template_id JOIN event_prize_balances b ON b.event_id=e.id
        LEFT JOIN LATERAL (
            SELECT player.display_name,registration.team_id
            FROM event_final_results result
            JOIN event_registrations registration ON registration.id=result.registration_id
            JOIN app_users player ON player.id=registration.user_id
            WHERE result.event_id=e.id AND result.final_rank=1 AND e.status IN ('results_public','completed')
              AND result.result_revision=(SELECT MAX(latest.result_revision)
                  FROM event_final_results latest WHERE latest.event_id=e.id)
            LIMIT 1
        ) winner ON TRUE
        LEFT JOIN event_teams champion_team ON champion_team.id=winner.team_id AND champion_team.event_id=e.id
                """;

    @GetMapping
    List<Event> list() {
        return db.sql(SUMMARY+" WHERE e.status<>'cancelled' ORDER BY e.starts_at DESC,e.id DESC LIMIT 100").query(Events::map).list();
    }

    record RefreshVersion(String revision,String status,boolean signupOpen,boolean started) {}

    @GetMapping("/{id}/refresh-version")
    RefreshVersion refreshVersion(@PathVariable long id) {
        return db.sql("""
            SELECT COALESCE((SELECT a.id FROM audit_events a WHERE a.event_id=e.id ORDER BY a.id DESC LIMIT 1),0),
                   e.status,e.status='registration_open' AND e.signup_closes_at>UTC_TIMESTAMP(6)
                      AND (e.signup_opens_at IS NULL OR e.signup_opens_at<=UTC_TIMESTAMP(6)),
                   e.starts_at<=UTC_TIMESTAMP(6)
            FROM events e WHERE e.id=?
            """).param(id).query((rs,row)->new RefreshVersion(rs.getString(1),rs.getString(2),
                rs.getBoolean(3),rs.getBoolean(4))).optional()
            .orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND,"赛事不存在"));
    }

    @GetMapping("/{id}")
    @Transactional(readOnly=true)
    Detail detail(@PathVariable long id,@RequestHeader(value="Authorization",required=false) String auth) {
        Event event = db.sql(SUMMARY+" WHERE e.id=?").param(id).query(Events::map).optional()
            .orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND,"赛事不存在"));
        Long actor=auth==null?null:accounts.requirePlayer(auth).id();
        String mine=actor==null?null:registration(id,actor);
        boolean canEdit=accounts.canManageEvent(actor,Long.parseLong(event.organizerId())) && beforeOrganizerEditDeadline(event);
        String issue=event.status().equals("draw_blocked")?db.sql("SELECT reason FROM event_draws WHERE event_id=? AND status='blocked' ORDER BY id DESC LIMIT 1")
            .param(id).query(String.class).optional().orElse(null):null;
        var rounds=drawRounds(id);
        List<Table> tables=rounds.isEmpty()?List.of():rounds.getFirst().tables();
        String cancellation=event.status().equals("cancelled")?db.sql("""
            SELECT reason FROM audit_events WHERE event_id=? AND action='event.cancelled' ORDER BY id DESC LIMIT 1
            """).param(id).query(String.class).optional().orElse(null):null;
        var registrants=db.sql("""
            SELECT u.display_name,r.status,r.user_id
            FROM event_registrations r JOIN app_users u ON u.id=r.user_id
            WHERE r.event_id=? AND r.status IN ('confirmed','waitlisted','removed')
            ORDER BY (r.status='confirmed') DESC,r.applied_at,r.id
            """).param(id).query((rs,row)->new Registrant(rs.getString(1),rs.getString(2),rs.getString(3))).list();
        return new Detail(event,mine,issue,cancellation,tables,rounds,registrants,
            statistics.publicBadges(registrants.stream().map(Registrant::playerId).toList(), true),
            event.teamSize()==null?List.of():teams.list(id),!event.advanceByTeamScore()?List.of():db.sql("""
                SELECT st.stage_no,team.name,SUM(gr.points) AS team_points,MAX(q.advanced) AS qualified
                FROM event_stages st
                JOIN event_draws d ON d.stage_id=st.id AND d.status='published'
                JOIN event_tables t ON t.draw_id=d.id
                JOIN event_games g ON g.table_id=t.id AND g.status='confirmed'
                JOIN event_game_results gr ON gr.game_id=g.id AND gr.state='confirmed'
                JOIN event_table_seats s ON s.id=gr.seat_id
                JOIN event_registrations r ON r.id=s.registration_id
                JOIN event_teams team ON team.id=r.team_id
                JOIN event_stage_standings q ON q.stage_id=st.id AND q.registration_id=r.id AND q.score_revision=1
                WHERE st.event_id=? AND st.kind='qualifier'
                GROUP BY st.stage_no,team.id,team.name ORDER BY st.stage_no DESC,team_points DESC,%s,team.id
                """.formatted(EventScores.TEAM_RANK_ORDER)).param(id).query((rs,row)->new TeamStanding(rs.getInt(1),rs.getString(2),rs.getLong(3),rs.getBoolean(4))).list(),canEdit,editVersion(event));
    }

    private List<DrawRound> drawRounds(long event) {
        record DrawSeat(int round,boolean complete,int table,int advanceCount,Seat seat,
                        long tableId,long registrationId,Integer gameLimit,boolean team) {}
        var rows=db.sql("""
            SELECT st.stage_no,st.status,t.table_no,t.advance_count,s.seat_no,u.display_name,q.advanced,r.user_id,
                   t.id,r.id,st.game_limit,e.advance_by_team_score,de.source='replacement',team.name,%s
            FROM event_stages st JOIN events e ON e.id=st.event_id
            JOIN event_draws d ON d.stage_id=st.id AND d.status='published'
            JOIN event_tables t ON t.draw_id=d.id
            JOIN event_table_seats s ON s.table_id=t.id AND s.vacated_at IS NULL
            JOIN event_registrations r ON r.id=s.registration_id
            JOIN event_draw_entries de ON de.draw_id=d.id AND de.registration_id=r.id
            JOIN app_users u ON u.id=r.user_id
            LEFT JOIN event_teams team ON team.id=r.team_id
            LEFT JOIN event_stage_standings q ON q.stage_id=st.id AND q.registration_id=r.id
                AND q.score_revision=(SELECT MAX(v.score_revision) FROM event_stage_standings v
                                      WHERE v.stage_id=st.id AND v.registration_id=r.id)
            WHERE st.event_id=? ORDER BY st.stage_no,t.table_no,(r.team_id IS NULL),r.team_id,s.seat_no
            """.formatted(EventScores.CAPTAIN_SEAT)).param(event).query((rs,row)->{
                boolean complete="completed".equals(rs.getString(2));
                int advanceCount=rs.getInt(4);
                boolean advanced=rs.getBoolean(7);
                Boolean outcome=complete&&advanceCount>0&&!rs.wasNull()?advanced:null;
                return new DrawSeat(rs.getInt(1),complete,rs.getInt(3),advanceCount,
                    new Seat(rs.getInt(5),rs.getString(6),outcome,rs.getString(8),rs.getBoolean(13),rs.getString(14),rs.getBoolean(15)),
                    rs.getLong(9),rs.getLong(10),rs.getObject(11,Integer.class),rs.getBoolean(12));
            }).list();
        var rounds=new java.util.LinkedHashMap<Integer,DrawRound>();
        var qualifiers=new java.util.HashMap<Long,java.util.Optional<java.util.Set<Long>>>();
        for(var row:rows) {
            var round=rounds.computeIfAbsent(row.round(),key->new DrawRound(key,row.complete(),new java.util.ArrayList<>()));
            var tables=round.tables();
            if(tables.isEmpty()||tables.getLast().number()!=row.table())
                tables.add(new Table(row.table(),row.advanceCount(),new java.util.ArrayList<>()));
            var seat=row.seat();
            if (!row.complete() && !row.team() && row.advanceCount()>0) {
                var qualified=qualifiers.computeIfAbsent(row.tableId(),
                    desk->scores.settledTableQualifiers(desk,row.advanceCount(),row.gameLimit()));
                seat=new Seat(seat.number(),seat.displayName(),
                    qualified.map(ids->ids.contains(row.registrationId())).orElse(null),seat.playerId(),seat.replacement(),seat.teamName(),seat.captain());
            }
            tables.getLast().seats().add(seat);
        }
        return List.copyOf(rounds.values());
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    Detail create(@RequestBody @Valid Create input,@RequestHeader(value="Authorization",required=false) String auth) {
        long actor=accounts.requireGameId(auth).id();
        boolean instant=Boolean.TRUE.equals(input.instantEvent())||input.startsAt()==null;
        Instant now=Instant.now();
        Instant opens=input.signupOpensAt();
        Instant closes=input.signupClosesAt();
        if (instant&&closes==null) closes=(opens!=null&&opens.isAfter(now)?opens:now).plusSeconds(1800);
        Instant starts=instant?closes.plusSeconds(1):input.startsAt();
        if (closes==null || starts==null || !closes.isAfter(now) || !starts.isAfter(closes))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"报名截止须晚于当前时间，开赛须晚于截止");
        if (opens!=null && !opens.isBefore(closes))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"报名开始须早于报名截止");
        var template=templates.allowed(input.templateId(),actor);
        Integer size=template.teamSize();
        if (size!=null&&(input.capacity()%size!=0||input.capacity()/size<2))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"按模板配置，参赛人数须能整分且至少有两队");
        if (template.singleTable() && input.capacity()!=8)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"单桌赛须设置 8 个参赛名额");
        if ((template.custom()||template.checkThreshold()!=null)&&!template.singleTable()&&(input.capacity()==8
            || !EventTemplates.canReachFinal(input.capacity(),template.advancePerTable())))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"该人数和晋级规则无法产生 8 人决赛");
        if(template.advanceByTeamScore()
                && !EventTemplates.canReachTeamFinal(input.capacity(),template.advancePerTable(),size))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"该人数与晋级配额无法让整队晋级至八人决赛");
        if(Boolean.TRUE.equals(template.teammatesTogether()) && input.capacity()%8!=0)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"同队选手同桌时，参赛人数须为 8 的倍数");
        long id=Ids.insert(db.sql("INSERT INTO events(organizer_id,title,capacity,signup_closes_at,starts_at,signup_opens_at,team_mode,team_size,teammates_together,advance_by_team_score,instant_event) VALUES (?,?,?,?,?,?,?,?,?,?,?)")
            .params(actor,input.title().strip(),input.capacity(),utc(closes),utc(starts))
            .param(6,utc(opens),java.sql.Types.TIMESTAMP).param(7,template.teamMode()).param(8,size,java.sql.Types.SMALLINT).param(9,template.teammatesTogether(),java.sql.Types.BOOLEAN).param(10,template.advanceByTeamScore()).param(11,instant));
        long version=Ids.insert(db.sql("""
            INSERT INTO event_rule_versions(event_id,template_id,version,published_by,instructions,rules)
            SELECT ?,id,1,?,?,JSON_OBJECT('regularGames',regular_games,'advancePerTable',advance_per_table,
                   'finalKind',IF(check_threshold IS NULL,final_kind,'check_bo5'),'finalGames',final_games,
                   'finalThreshold',final_threshold,'checkThreshold',check_threshold,'singleTable',single_table,
                   'teamMode',team_mode,'teamSize',team_size,'teammatesTogether',teammates_together,'advanceByTeamScore',advance_by_team_score,'points',JSON_ARRAY(9,7,6,5,4,3,2,1),'tieBreak',JSON_ARRAY('best_ranks','last_rank'))
            FROM event_rule_templates WHERE id=?
            """).params(id,actor,input.instructions().strip(),input.templateId()));
        db.sql("UPDATE events SET active_rule_version_id=?,status='registration_open' WHERE id=?").params(version,id).update();
        if (input.initialFen()!=null && input.initialFen()>0) {
            db.sql("""
                INSERT INTO event_sponsorships(event_id,kind,submitted_by,amount_fen,status,request_key,confirmed_by,confirmed_at)
                VALUES (?,'initial',?,?,'confirmed','initial',?,UTC_TIMESTAMP(6))
                """).params(id,actor,input.initialFen(),actor).update();
        }
        audit(id,actor,"event.published",id);
        return detail(id,auth);
    }

    record Edit(@NotBlank @Size(max=160) String title, @NotBlank @Size(max=8000) String instructions,
                Instant signupClosesAt, Instant startsAt, @NotBlank @Size(max=500) String reason,
                @Pattern(regexp="[0-9a-f-]{36}") String expectedVersion) {}

    @PutMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    void editOwnEvent(@PathVariable long id, @Valid @RequestBody Edit input,
                      @RequestHeader(value="Authorization", required=false) String auth) {
        edit(id,input,accounts.requirePlayer(auth).id(),false);
    }

    void edit(long id, Edit input, long actor, boolean administrator) {
        var locked=lock(id);
        if (!administrator) requireOrganizer(locked,actor);
        var event=detail(id,null).event();
        if (!editableEventStatus(event.status()) || !administrator && !beforeOrganizerEditDeadline(event))
            throw new ResponseStatusException(HttpStatus.CONFLICT,"仅可修改尚未开赛的赛事");
        if (input.expectedVersion()!=null && !input.expectedVersion().equals(editVersion(event)))
            throw new ResponseStatusException(HttpStatus.CONFLICT,"赛事已被更新，请刷新详情后再修改");

        boolean changeCutoff = input.signupClosesAt()!=null && !input.signupClosesAt().equals(event.signupClosesAt());
        boolean changeStart = input.startsAt()!=null && !input.startsAt().equals(event.startsAt());
        boolean canRescheduleSignup = List.of("registration_open","draw_pending","draw_blocked").contains(event.status());
        if ((changeCutoff && !canRescheduleSignup) || (event.instantEvent() && (changeCutoff || changeStart)))
            throw new ResponseStatusException(HttpStatus.CONFLICT,"当前赛事状态不支持修改所选时间");
        Instant cutoff = changeCutoff ? input.signupClosesAt() : event.signupClosesAt();
        Instant start = changeStart ? input.startsAt() : event.startsAt();
        Instant now = Instant.now();
        if ((changeCutoff && (!cutoff.isAfter(now) || (event.signupOpensAt()!=null && !cutoff.isAfter(event.signupOpensAt()))))
                || (changeStart && !start.isAfter(now)) || !start.isAfter(cutoff))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"新截止时间须晚于当前时间和报名开始，开赛须晚于截止");

        String title=input.title().strip();
        String instructions=input.instructions().strip();
        if (!changeCutoff && !changeStart && title.equals(event.title()) && instructions.equals(event.instructions())) return;
        String status = changeCutoff && canRescheduleSignup ? "registration_open" : event.status();
        db.sql("""
            UPDATE events SET title=?,signup_closes_at=?,starts_at=?,status=?,
                signup_locked_at=IF(?='registration_open',NULL,signup_locked_at) WHERE id=?
            """).params(title,utc(cutoff),
                utc(start),status,status,id).update();
        db.sql("""
            UPDATE event_rule_versions v JOIN events e ON e.active_rule_version_id=v.id
            SET v.instructions=? WHERE e.id=?
            """).params(instructions,id).update();
        db.sql("""
            INSERT INTO audit_events(actor_id,event_id,action,object_type,object_key,reason,before_data,after_data)
            VALUES (?,?,'event.details_updated','event',?,?,
                    JSON_OBJECT('status',?,'title',?,'instructions',?,'signupClosesAt',?,'startsAt',?),
                    JSON_OBJECT('status',?,'title',?,'instructions',?,'signupClosesAt',?,'startsAt',?))
            """).params(actor,id,Long.toString(id),input.reason().strip(),event.status(),event.title(),event.instructions(),
                event.signupClosesAt().toString(),event.startsAt().toString(),status,title,
                instructions,cutoff.toString(),start.toString()).update();
    }

    private static String editVersion(Event event) {
        String title=event.title();
        String instructions=event.instructions();
        String snapshot=String.join("|",event.id(),event.status(),event.organizerId(),
            event.signupClosesAt().toString(),event.startsAt().toString(),
            title.length()+":"+title,instructions.length()+":"+instructions);
        return UUID.nameUUIDFromBytes(snapshot.getBytes(StandardCharsets.UTF_8)).toString();
    }

    private static boolean editableEventStatus(String status) {
        return List.of("registration_open","draw_pending","draw_blocked","drawn").contains(status);
    }

    private static boolean beforeOrganizerEditDeadline(Event event) {
        return editableEventStatus(event.status()) && event.startsAt().isAfter(Instant.now());
    }

    record ReserveInvite(@NotBlank @Size(max=100) String gameId) {}
    record InviteReply(@NotNull Boolean accept) {}
    record ReserveInvitation(String eventId,String title,String inviter,String status,boolean available) {}

    @PostMapping("/{id}/reserve-invitations")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    void inviteReserve(@PathVariable long id,@Valid @RequestBody ReserveInvite input,
                       @RequestHeader(value="Authorization",required=false) String auth) {
        inviteReserve(id,input,accounts.requirePlayer(auth).id(),false);
    }

    void inviteReserve(long id,ReserveInvite input,long actor,boolean administrator) {
        var locked=lock(id);
        if (!administrator) requireOrganizer(locked,actor);
        requireReserveWindow(id,locked);
        long target=db.sql("SELECT id FROM app_users WHERE active_game_id=LOWER(?) AND status='active'")
            .param(input.gameId().strip()).query(Long.class).optional()
            .orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND,"未找到可参赛的战网 ID"));
        if (actor==target || locked.organizer()==target)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"不能邀请自己或赛事主办方");
        requireNewReserve(id,target);
        if (db.sql("SELECT EXISTS(SELECT 1 FROM event_reserve_invitations WHERE event_id=? AND user_id=? AND status='pending')")
                .params(id,target).query(Boolean.class).single()) return;
        db.sql("""
            INSERT INTO event_reserve_invitations(event_id,user_id,invited_by) VALUES (?,?,?)
            ON DUPLICATE KEY UPDATE invited_by=?,status='pending',created_at=UTC_TIMESTAMP(6)
            """).params(id,target,actor,actor).update();
        audit(id,actor,"event.reserve_invited",id);
    }

    @GetMapping("/reserve-invitations/mine")
    List<ReserveInvitation> reserveInvitations(@RequestHeader(value="Authorization",required=false) String auth) {
        long actor=accounts.requirePlayer(auth).id();
        return db.sql("""
            SELECT e.id,e.title,u.display_name,i.status,
              (e.status='running' OR (e.status='drawn' AND e.starts_at<=UTC_TIMESTAMP(6)))
              AND (NOT e.advance_by_team_score OR (SELECT MAX(stage_no) FROM event_stages WHERE event_id=e.id)=1)
            FROM event_reserve_invitations i JOIN events e ON e.id=i.event_id
            JOIN app_users u ON u.id=i.invited_by WHERE i.user_id=?
            ORDER BY i.created_at DESC,i.id DESC
            """).param(actor).query((rs,row)->new ReserveInvitation(rs.getString(1),rs.getString(2),rs.getString(3),
                rs.getString(4),rs.getBoolean(5))).list();
    }

    @PutMapping("/{id}/reserve-invitations/mine")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    void replyReserve(@PathVariable long id,@Valid @RequestBody InviteReply reply,
                      @RequestHeader(value="Authorization",required=false) String auth) {
        long actor=accounts.requireGameId(auth).id();
        var locked=lock(id);
        String state=db.sql("SELECT status FROM event_reserve_invitations WHERE event_id=? AND user_id=?")
            .params(id,actor).query(String.class).optional()
            .orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND,"没有该赛事的替补邀请"));
        String result=reply.accept()?"accepted":"declined";
        if (state.equals(result)) return;
        if (!state.equals("pending")) throw new ResponseStatusException(HttpStatus.CONFLICT,"邀请已处理");
        if (reply.accept()) {
            requireReserveWindow(id,locked);
            requireNewReserve(id,actor);
            db.sql("""
                INSERT INTO event_registrations(event_id,user_id,status) VALUES (?,?,'waitlisted')
                ON DUPLICATE KEY UPDATE status='waitlisted',applied_at=UTC_TIMESTAMP(6),confirmed_at=NULL,team_id=NULL
                """).params(id,actor).update();
        }
        db.sql("UPDATE event_reserve_invitations SET status=? WHERE event_id=? AND user_id=?")
            .params(result,id,actor).update();
        audit(id,actor,reply.accept()?"event.reserve_accepted":"event.reserve_declined",id);
    }

    private void requireNewReserve(long event,long player) {
        String current=registration(event,player);
        if (current!=null && !current.equals("withdrawn"))
            throw new ResponseStatusException(HttpStatus.CONFLICT,"该玩家已参赛、在候补名单中或已被移除");
    }

    private void requireReserveWindow(long id,Locked event) {
        if (!(event.status().equals("running") || event.status().equals("drawn") && event.prizeClosed())
                || !db.sql("""
                    SELECT NOT advance_by_team_score OR (SELECT MAX(stage_no) FROM event_stages WHERE event_id=events.id)=1
                    FROM events WHERE id=?
                    """).param(id).query(Boolean.class).single())
            throw new ResponseStatusException(HttpStatus.CONFLICT,"仅可在赛事进行中邀请候补。按团队总分晋级的赛事后续轮次需要整队递补");
    }

    @PostMapping("/{id}/registration")
    @Transactional
    Registration join(@PathVariable long id,@Valid @RequestBody(required=false) Join input,
                      @RequestHeader(value="Authorization",required=false) String auth) {
        long actor=accounts.requireGameId(auth).id();
        var event=lock(id);
        if (!event.registrationOpen()) throw conflict(event.registrationPending()?"报名尚未开始":"报名已截止");
        String existing=registration(id,actor);
        if ("confirmed".equals(existing)||"waitlisted".equals(existing)) return new Registration(existing);
        if ("removed".equals(existing)) throw conflict("报名已被移除");
        int confirmed=db.sql("SELECT COUNT(*) FROM event_registrations WHERE event_id=? AND status='confirmed'")
            .param(id).query(Integer.class).single();
        Long team=null;
        if (event.teamMode().equals("free")) team=teams.choose(id,event.capacity(),event.teamSize(),input);
        else if (input!=null&&(input.teamId()!=null||input.teamName()!=null)) throw conflict("该场赛事不能手动选队");
        String status=confirmed<event.capacity()?"confirmed":"waitlisted";
        db.sql("""
            INSERT INTO event_registrations(event_id,user_id,status,confirmed_at,team_id)
            VALUES (?,?,?,IF(?='confirmed',UTC_TIMESTAMP(6),NULL),?)
            ON DUPLICATE KEY UPDATE status=?,applied_at=UTC_TIMESTAMP(6),confirmed_at=IF(?='confirmed',UTC_TIMESTAMP(6),NULL),team_id=?
            """).params(id,actor,status,status).param(5,team,java.sql.Types.BIGINT)
            .param(6,status).param(7,status).param(8,team,java.sql.Types.BIGINT).update();
        if(event.instantEvent() && confirmed+1==event.capacity()) {
            db.sql("""
                UPDATE events SET signup_closes_at=GREATEST(UTC_TIMESTAMP(6),
                    COALESCE(signup_opens_at+INTERVAL 1 MICROSECOND,UTC_TIMESTAMP(6))),
                    starts_at=signup_closes_at+INTERVAL 1 MICROSECOND
                WHERE id=?
                """).param(id).update();
        }
        audit(id,actor,"event.registration_"+status,actor);
        return new Registration(status);
    }

    @DeleteMapping("/{id}/registration")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    void withdraw(@PathVariable long id,@RequestHeader(value="Authorization",required=false) String auth) {
        long actor=accounts.requirePlayer(auth).id();
        var event=lock(id);
        if (!List.of("registration_open","drawn","running","draw_blocked").contains(event.status()))
            throw conflict("当前赛事状态不可弃权");
        String previous=registration(id,actor);
        if (!"confirmed".equals(previous)&&!"waitlisted".equals(previous)) return;
        if ("confirmed".equals(previous) && List.of("drawn","running").contains(event.status())) {
            scores.withdrawFromDraw(id,actor);
            return;
        }
        db.sql("UPDATE event_registrations SET status='withdrawn',team_id=NULL WHERE event_id=? AND user_id=?").params(id,actor).update();
        if ("confirmed".equals(previous) && event.status().equals("registration_open")) {
            db.sql("""
                UPDATE event_registrations SET status='confirmed',confirmed_at=UTC_TIMESTAMP(6)
                WHERE event_id=? AND status='waitlisted' ORDER BY applied_at,id LIMIT 1
                """).param(id).update();
        }
        if (event.teamMode().equals("free")) teams.removeEmpty(id);
        audit(id,actor,"event.registration_withdrawn",actor);
    }

    @GetMapping("/{id}/sponsors")
    List<Sponsor> sponsors(@PathVariable long id,@RequestHeader(value="Authorization",required=false) String auth) {
        Long actor=auth==null?null:accounts.requirePlayer(auth).id();
        var event=readEvent(id,false);
        boolean organizer=accounts.canManageEvent(actor,event.organizer());
        boolean cancelled=event.status().equals("cancelled");
        return db.sql("""
            SELECT s.id,IF(s.public_anonymous,'匿名赞助人',u.display_name),s.amount_fen,s.status,s.kind
            FROM event_sponsorships s JOIN app_users u ON u.id=s.submitted_by
            WHERE s.event_id=? AND (s.status IN ('confirmed','refunded') OR ? OR s.submitted_by=?) ORDER BY s.id
            """).params(id,organizer,actor==null?0:actor).query((rs,row)->new Sponsor(rs.getString(1),rs.getString(2),
                rs.getLong(3),rs.getString(4),rs.getString(5),
                organizer&&!event.prizeClosed()&&!cancelled&&rs.getString(4).equals("pending"),
                organizer&&cancelled&&rs.getString(5).equals("additional")&&rs.getString(4).equals("confirmed"))).list();
    }

    @PostMapping("/{id}/sponsors")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    void sponsor(@PathVariable long id,@RequestBody @Valid SponsorRequest input,
                 @RequestHeader(value="Authorization",required=false) String auth) {
        long actor=accounts.requirePlayer(auth).id();
        var event=lock(id);
        var saved=db.sql("SELECT amount_fen FROM event_sponsorships WHERE event_id=? AND submitted_by=? AND request_key=?")
            .params(id,actor,input.requestKey()).query(Long.class).optional();
        if (saved.isPresent()) {
            if (!saved.get().equals(input.amountFen())) throw conflict("该登记请求已使用");
            return;
        }
        if (event.prizeClosed() || !List.of("registration_open","drawn","draw_blocked").contains(event.status())) throw conflict("当前状态暂停赞助登记");
        if (input.requestKey().equals("initial")) throw conflict("该登记请求已使用");
        long sponsor=Ids.insert(db.sql("""
            INSERT INTO event_sponsorships(event_id,kind,submitted_by,amount_fen,public_anonymous,note,request_key)
            VALUES (?,'additional',?,?,?,?,?)
            """).param(id).param(actor).param(input.amountFen()).param(Boolean.TRUE.equals(input.anonymous()))
                .param(5,input.note(),java.sql.Types.VARCHAR).param(6,input.requestKey()));
        audit(id,actor,"event.sponsor_registered",sponsor);
    }

    @PostMapping("/{id}/sponsors/{sponsorId}/confirm")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    void confirmSponsor(@PathVariable long id,@PathVariable long sponsorId,
                        @RequestHeader(value="Authorization",required=false) String auth) {
        long actor=accounts.requirePlayer(auth).id();
        var event=lock(id);
        requireOrganizer(event,actor);
        String status=db.sql("SELECT status FROM event_sponsorships WHERE id=? AND event_id=?").params(sponsorId,id)
            .query(String.class).optional().orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND,"赞助记录不存在"));
        if ("confirmed".equals(status)) return;
        if (!"pending".equals(status) || event.prizeClosed() || event.status().equals("cancelled")) throw conflict("该赞助无法确认，奖池可能已锁定");
        db.sql("""
            UPDATE event_sponsorships SET status='confirmed',confirmed_by=?,confirmed_at=UTC_TIMESTAMP(6)
            WHERE id=? AND event_id=? AND status='pending'
            """).params(actor,sponsorId,id).update();
        audit(id,actor,"event.sponsor_confirmed",sponsorId);
    }

    @PostMapping("/{id}/cancel")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    void cancel(@PathVariable long id,@RequestBody @Valid Cancel input,
                @RequestHeader(value="Authorization",required=false) String auth) {
        long actor=accounts.requirePlayer(auth).id();
        var event=lock(id);
        requireOrganizer(event,actor);
        cancelLocked(id,actor,event,input.reason());
    }

    void cancelForModeration(long id, long actor, String reason) {
        cancelLocked(id,actor,lock(id),reason);
    }

    private void cancelLocked(long id, long actor, Locked event, String reason) {
        if (event.status().equals("cancelled")) return;
        if (!List.of("registration_open","draw_pending","draw_blocked","drawn").contains(event.status()))
            throw conflict("已有正式成绩的赛事无法直接取消");
        int closed=db.sql("""
            UPDATE event_sponsorships SET status='rejected'
            WHERE event_id=? AND kind='additional' AND status='pending'
            """).param(id).update();
        db.sql("UPDATE events SET status='cancelled' WHERE id=?").param(id).update();
        db.sql("""
            INSERT INTO audit_events(actor_id,event_id,action,object_type,object_key,reason,after_data)
            VALUES (?,?,'event.cancelled','event',?,?,JSON_OBJECT('closedPendingSponsorships',?))
            """).params(actor,id,Long.toString(id),reason.strip(),closed).update();
        socket.changedAfterCommit(id);
    }

    @PostMapping("/{id}/sponsors/{sponsorId}/refund")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    void refund(@PathVariable long id,@PathVariable long sponsorId,@RequestBody @Valid Refund input,
                @RequestHeader(value="Authorization",required=false) String auth) {
        long actor=accounts.requirePlayer(auth).id();
        var event=lock(id);
        requireOrganizer(event,actor);
        if(!event.status().equals("cancelled")) throw conflict("仅取消赛事可登记退款");
        String status=db.sql("""
            SELECT status FROM event_sponsorships WHERE id=? AND event_id=? AND kind='additional'
            """).params(sponsorId,id).query(String.class).optional()
            .orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND,"追加赞助记录不存在"));
        if(status.equals("refunded")) return;
        if(!status.equals("confirmed")) throw conflict("仅已确认到账的追加赞助可登记退款");
        db.sql("""
            UPDATE event_sponsorships SET status='refunded',refunded_by=?,refunded_at=UTC_TIMESTAMP(6)
            WHERE id=? AND event_id=?
            """).params(actor,sponsorId,id).update();
        db.sql("""
            INSERT INTO audit_events(actor_id,event_id,action,object_type,object_key,reason,before_data,after_data)
            VALUES (?,?,'event.sponsor_refunded','event_sponsor',?,?,JSON_OBJECT('status','confirmed'),JSON_OBJECT('status','refunded'))
            """).params(actor,id,Long.toString(sponsorId)).param(4,input.note(),java.sql.Types.VARCHAR).update();
    }

    private void requireOrganizer(Locked event,long actor) {
        if(!accounts.canManageEvent(actor,event.organizer())) throw new ResponseStatusException(HttpStatus.FORBIDDEN,"仅主办方或协办管理员可执行");
    }

    private Locked lock(long id) {
        return readEvent(id,true);
    }

    private Locked readEvent(long id,boolean lock) {
        return db.sql("""
            SELECT organizer_id,capacity,status,status='registration_open' AND signup_closes_at>UTC_TIMESTAMP(6)
                       AND (signup_opens_at IS NULL OR signup_opens_at<=UTC_TIMESTAMP(6)),
                   prize_locked_at IS NOT NULL OR starts_at<=UTC_TIMESTAMP(6),
                   status='registration_open' AND COALESCE(signup_opens_at>UTC_TIMESTAMP(6),FALSE),team_mode,team_size,instant_event
            FROM events WHERE id=?
            """+(lock?" FOR UPDATE":"")).param(id).query((rs,row)->new Locked(rs.getLong(1),rs.getInt(2),rs.getString(3),rs.getBoolean(4),rs.getBoolean(5),
                rs.getBoolean(6),rs.getString(7),rs.getObject(8,Integer.class),rs.getBoolean(9)))
            .optional().orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND,"赛事不存在"));
    }
    private String registration(long event,long actor) {
        return db.sql("SELECT status FROM event_registrations WHERE event_id=? AND user_id=?").params(event,actor)
            .query(String.class).optional().orElse(null);
    }
    private void audit(long event,long actor,String action,long target) {
        db.sql("INSERT INTO audit_events(actor_id,event_id,action,object_type,object_key) VALUES (?,?,?,'event',?)")
            .params(actor,event,action,Long.toString(target)).update();
        socket.changedAfterCommit(event);
    }
    private static LocalDateTime utc(Instant value) {
        return value==null?null:LocalDateTime.ofInstant(value,ZoneOffset.UTC);
    }
    private static final JsonMapper JSON = JsonMapper.builder().build();
    private static final TypeReference<List<String>> MEMBER_LIST = new TypeReference<>() {};

    private static ChampionTeam championTeam(java.sql.ResultSet rs) throws java.sql.SQLException {
        String name = rs.getString("champion_team_name");
        if (name==null) return null;
        String members = rs.getString("champion_team_members");
        return new ChampionTeam(name,members==null ? List.of() : JSON.readValue(members,MEMBER_LIST).stream().sorted().toList());
    }

    private static Event map(java.sql.ResultSet rs,int row) throws java.sql.SQLException {
        var signupOpensAt=rs.getObject("signup_opens_at",LocalDateTime.class);
        return new Event(rs.getString("id"),rs.getString("organizer_id"),rs.getString("display_name"),rs.getString("title"),
            rs.getInt("capacity"),rs.getInt("confirmed"),rs.getInt("waiting"),
            rs.getObject("signup_closes_at",LocalDateTime.class).toInstant(ZoneOffset.UTC),
            rs.getObject("starts_at",LocalDateTime.class).toInstant(ZoneOffset.UTC),
            rs.getString("status"),rs.getString("template"),rs.getString("instructions"),rs.getBigDecimal("pool_fen").longValueExact(),
            signupOpensAt==null?null:signupOpensAt.toInstant(ZoneOffset.UTC),rs.getString("team_mode"),rs.getObject("team_size",Integer.class),rs.getObject("teammates_together",Boolean.class),rs.getBoolean("advance_by_team_score"),rs.getBoolean("instant_event"),rs.getString("champion"),championTeam(rs));
    }
    private static ResponseStatusException conflict(String reason) {
        return new ResponseStatusException(HttpStatus.CONFLICT,reason);
    }
}
