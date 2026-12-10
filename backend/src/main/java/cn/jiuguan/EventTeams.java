package cn.jiuguan;

import cn.jiuguan.dto.EventJoin;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Random;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.RowCallbackHandler;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

@Service
public class EventTeams {
    private final JdbcClient db;

    EventTeams(JdbcClient db) {
        this.db = db;
    }

    public record Team(String id, String name, List<String> members) {}
    record Settings(String mode, Integer size) {}

    public List<Team> list(long event) {
        var teams = new LinkedHashMap<String, Team>();
        db.sql("""
            SELECT t.id,t.name,u.display_name FROM event_teams t
            LEFT JOIN event_registrations r ON r.team_id=t.id AND r.status='confirmed'
            LEFT JOIN app_users u ON u.id=r.user_id
            WHERE t.event_id=? ORDER BY t.id,r.id
            """).param(event).query((RowCallbackHandler) rs -> {
                String id = rs.getString(1);
                String name = rs.getString(2);
                Team team = teams.computeIfAbsent(id, key -> new Team(key,name,new ArrayList<>()));
                String member = rs.getString(3);
                if (member != null) team.members().add(member);
            });
        return List.copyOf(teams.values());
    }

    public long choose(long event, int capacity, int size, EventJoin input) {
        String name = input == null || input.teamName() == null ? "" : input.teamName().strip();
        String team = input == null || input.teamId() == null ? "" : input.teamId();
        if (name.isEmpty() == team.isEmpty()) throw conflict("请选择一支战队，或填写名称创建战队");
        if (!team.isEmpty()) {
            return db.sql("""
                SELECT t.id FROM event_teams t WHERE t.event_id=? AND t.id=?
                AND (SELECT COUNT(*) FROM event_registrations r WHERE r.team_id=t.id AND r.status='confirmed')<?
                """).params(event,Long.parseLong(team),size).query(Long.class).optional()
                .orElseThrow(()->conflict("该战队已满或不存在"));
        }
        if (db.sql("SELECT COUNT(*) FROM event_teams WHERE event_id=?").param(event).query(Integer.class).single() >= capacity/size)
            throw conflict("战队名额已满，请加入已有战队");
        if (db.sql("SELECT EXISTS(SELECT 1 FROM event_teams WHERE event_id=? AND LOWER(name)=LOWER(?))")
            .params(event,name).query(Boolean.class).single()) throw conflict("战队名称已存在");
        return create(event,name);
    }

    public void removeEmpty(long event) {
        db.sql("""
            DELETE FROM event_teams WHERE event_id=? AND NOT EXISTS (
                SELECT 1 FROM event_registrations r WHERE r.team_id=event_teams.id
            )
            """).param(event).update();
    }

    String validateDraw(long event, Settings settings, List<EventDraws.Entry> entries) {
        if (settings.mode().equals("individual") || entries.isEmpty()) return null;
        if (settings.mode().equals("random"))
            return entries.size()%settings.size()==0 ? null : "有效报名人数无法组成等人数战队";
        var counts = new HashMap<Long,Integer>();
        for (var entry : entries) {
            if (entry.teamId()==null) return "有选手尚未加入战队";
            counts.merge(entry.teamId(),1,Integer::sum);
        }
        long teams = db.sql("SELECT COUNT(*) FROM event_teams WHERE event_id=?").param(event).query(Long.class).single();
        return counts.size()==teams && counts.values().stream().allMatch(n -> n.equals(settings.size()))
            ? null : "报名截止时有战队未满员，暂无法分桌";
    }

    void assignRandom(long event, int size, List<EventDraws.Entry> entries, long seed) {
        var shuffled = new ArrayList<>(entries);
        Collections.shuffle(shuffled,new Random(seed));
        for (int offset=0; offset<shuffled.size(); offset+=size) {
            long team = create(event,"战队 "+(offset/size+1));
            for (var entry : shuffled.subList(offset,offset+size)) {
                db.sql("UPDATE event_registrations SET team_id=? WHERE id=?").params(team,entry.registration()).update();
            }
        }
    }

    private long create(long event, String name) {
        return Ids.insert(db.sql("INSERT INTO event_teams(event_id,name) VALUES (?,?)").params(event,name));
    }

    private static ResponseStatusException conflict(String reason) {
        return new ResponseStatusException(HttpStatus.CONFLICT,reason);
    }
}
