package cn.jiuguan.service;

import cn.jiuguan.common.Problems;
import cn.jiuguan.dto.LeaderboardRow;
import cn.jiuguan.mapper.CommunitySeasonMapper;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Objects;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class CommunitySeasonService {
    public record Season(String id, String name, Instant startsAt, Instant endsAt) {}
    private final CommunitySeasonMapper seasons;

    public CommunitySeasonService(CommunitySeasonMapper seasons) {
        this.seasons = seasons;
    }

    public List<Season> list() {
        return seasons.seasons().stream().map(row -> new Season(Long.toString(row.id()), row.name(),
            row.startsAt().toInstant(ZoneOffset.UTC), row.endsAt() == null ? null : row.endsAt().toInstant(ZoneOffset.UTC)))
            .toList();
    }

    @Transactional
    public void switchSeason(String input, String expected, long actor) {
        String name = input.strip();
        Long current = seasons.lockCurrent();
        if (!Objects.equals(expected, current == null ? "0" : Long.toString(current)))
            throw Problems.of(HttpStatus.CONFLICT, "当前赛季已变化，请刷新后再切换");
        if (seasons.nameExists(name))
            throw Problems.of(HttpStatus.CONFLICT, "该赛季名称已使用");
        var at = seasons.now();
        if (current != null) seasons.close(current, at);
        seasons.create(name, at, actor);
        long next = seasons.findId(name);
        seasons.selectCurrent(next);
        seasons.audit(actor, current, next, name);
    }

    @Transactional(readOnly = true)
    public List<LeaderboardRow> hostedRankings(String season) {
        if (season == null || season.equals("current")) {
            return list().stream().filter(row -> row.endsAt() == null).findFirst()
                .map(row -> seasons.hostedBySeason(Long.parseLong(row.id())))
                .orElseGet(seasons::hostedAllTime);
        }
        if (season.equals("all")) return seasons.hostedAllTime();
        long id;
        try {
            id = Long.parseLong(season);
        } catch (NumberFormatException invalid) {
            throw Problems.of(HttpStatus.BAD_REQUEST, "请选择有效的赛季");
        }
        if (!seasons.exists(id)) throw Problems.of(HttpStatus.NOT_FOUND, "赛季不存在");
        return seasons.hostedBySeason(id);
    }
}
