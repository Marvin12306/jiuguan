package cn.jiuguan.service;

import cn.jiuguan.common.DrawEntry;
import cn.jiuguan.common.EventTeamSettings;
import cn.jiuguan.common.Problems;
import cn.jiuguan.dto.EventJoin;
import cn.jiuguan.dto.EventTeam;
import cn.jiuguan.entity.EventTeamEntity;
import cn.jiuguan.mapper.EventRegistrationMapper;
import cn.jiuguan.mapper.EventTeamMapper;
import cn.jiuguan.mapper.model.EventTeamMemberRow;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Random;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

/**
 * 战队：报名时选队或建队、抽签前校验战队是否齐整、随机分队。
 *
 * <p>队名在库里不区分大小写判重（比较时转小写），避免出现「甲队」和「甲隊」这种近似重名。
 */
@Service
public class EventTeamService {
    private final EventTeamMapper teams;
    private final EventRegistrationMapper registrations;

    public EventTeamService(EventTeamMapper teams, EventRegistrationMapper registrations) {
        this.teams = teams;
        this.registrations = registrations;
    }

    /** 战队列表，含已确认队员；没有队员的战队也在。 */
    public List<EventTeam> list(long event) {
        var grouped = new LinkedHashMap<String, EventTeam>();
        for (EventTeamMemberRow row : teams.selectMembers(event)) {
            var team = grouped.computeIfAbsent(row.teamId(),
                key -> new EventTeam(key, row.name(), new ArrayList<>()));
            if (row.member() != null) team.members().add(row.member());
        }
        return List.copyOf(grouped.values());
    }

    /**
     * 报名时选队：给 teamId 加入已有战队，或给 teamName 新建战队，二选一。
     * 返回选中的战队 ID。
     */
    public long choose(long event, int capacity, int size, EventJoin input) {
        String name = input == null || input.teamName() == null ? "" : input.teamName().strip();
        String team = input == null || input.teamId() == null ? "" : input.teamId();
        if (name.isEmpty() == team.isEmpty()) throw conflict("请选择一支战队，或填写名称创建战队");
        if (!team.isEmpty()) {
            Long id = teams.selectJoinable(event, Long.parseLong(team), size);
            if (id == null) throw conflict("该战队已满或不存在");
            return id;
        }
        if (teams.countByEvent(event) >= capacity / size)
            throw conflict("战队名额已满，请加入已有战队");
        if (teams.existsName(event, name)) throw conflict("战队名称已存在");
        return create(event, name);
    }

    /** 清掉没有任何报名的空战队。 */
    public void removeEmpty(long event) {
        teams.deleteEmpty(event);
    }

    /**
     * 抽签前校验战队是否齐整。返回 null 表示可以分桌，否则返回给用户看的原因。
     */
    public String validateDraw(long event, EventTeamSettings settings, List<DrawEntry> entries) {
        if (settings.mode().equals("individual") || entries.isEmpty()) return null;
        if (settings.mode().equals("random"))
            return entries.size() % settings.size() == 0 ? null : "有效报名人数无法组成等人数战队";
        var counts = new HashMap<Long, Integer>();
        for (var entry : entries) {
            if (entry.teamId() == null) return "有选手尚未加入战队";
            counts.merge(entry.teamId(), 1, Integer::sum);
        }
        long total = teams.countByEvent(event);
        return counts.size() == total && counts.values().stream().allMatch(n -> n.equals(settings.size()))
            ? null : "报名截止时有战队未满员，暂无法分桌";
    }

    /** 随机分队：按 seed 打乱后每 size 人一队。seed 落库后可复现。 */
    public void assignRandom(long event, int size, List<DrawEntry> entries, long seed) {
        var shuffled = new ArrayList<>(entries);
        Collections.shuffle(shuffled, new Random(seed));
        for (int offset = 0; offset < shuffled.size(); offset += size) {
            long team = create(event, "战队 " + (offset / size + 1));
            for (var entry : shuffled.subList(offset, offset + size)) {
                registrations.assignTeam(entry.registration(), team);
            }
        }
    }

    private long create(long event, String name) {
        var team = new EventTeamEntity();
        team.setEventId(event);
        team.setName(name);
        teams.insert(team);
        return team.getId();
    }

    private static org.springframework.web.server.ResponseStatusException conflict(String reason) {
        return Problems.of(HttpStatus.CONFLICT, reason);
    }
}
