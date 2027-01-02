package cn.jiuguan.ai;

import cn.jiuguan.common.Problems;
import cn.jiuguan.mapper.CommunitySeasonMapper;
import cn.jiuguan.mapper.CommunitySeasonMapper.Season;
import cn.jiuguan.mapper.PlayerStatisticsMapper;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

/** 所有生成入口只接受服务端统计事实。scope 和 version 仅用于站内缓存，不传给模型。 */
@Service
public class AiFacts {
    public record Fact(String key, String title, String text) {}
    public record Context(String scope, String version, String title, List<Fact> facts, String analysisBrief) {
        public Context(String scope, String version, String title, List<Fact> facts) {
            this(scope,version,title,facts,null);
        }
        public Context {
            facts = List.copyOf(facts);
        }
    }

    private final JdbcTemplate db;
    private final PlayerStatisticsMapper statistics;
    private final CommunitySeasonMapper seasons;
    private final AiEventFacts events;

    public AiFacts(JdbcTemplate db, PlayerStatisticsMapper statistics, CommunitySeasonMapper seasons,
                   AiEventFacts events) {
        this.db = db;
        this.statistics = statistics;
        this.seasons = seasons;
        this.events = events;
    }

    // 统计和明细取同一个已提交快照。生成文本时已经释放数据库连接。
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public Context build(String feature, long actor, long eventId, String season, LocalDate day, String topic) {
        return switch (feature) {
            case "assistant", "report" -> events.build(actor, eventId, feature.equals("report"), topic);
            case "analysis" -> analysis(actor, season);
            case "daily" -> daily(day);
            default -> throw Problems.of(HttpStatus.BAD_REQUEST, "请选择有效的酒馆助手功能");
        };
    }

    private Context analysis(long actor, String selection) {
        boolean current = selection == null || selection.isBlank() || selection.equals("current");
        Season season = seasons.seasons().stream()
            .filter(s -> current ? s.endsAt() == null : Long.toString(s.id()).equals(selection))
            .findFirst().orElseThrow(() -> current
                ? Problems.of(HttpStatus.CONFLICT, "暂未开启赛季")
                : Problems.of(HttpStatus.NOT_FOUND, "赛季不存在"));
        var row = statistics.selectSummary(actor, season);
        long games = row.casualGames() + row.competitionGames();
        if (games == 0) throw Problems.of(HttpStatus.CONFLICT, "这个赛季还没有已确认的成绩");
        long wins = row.casualWins() + row.competitionWins();
        long top = row.casualTopFour() + row.competitionTopFour();
        var facts = new ArrayList<Fact>();
        facts.add(new Fact("summary", "赛季总览", "本赛季已确认 " + games + " 局，其中 " + wins
            + " 局第一，" + top + " 局前四，前四率 " + percent(top, games) + "。"));
        if (row.casualGames() > 0) {
            facts.add(performance("casual", "日常内战", row.casualGames(), row.casualPoints(),
                row.casualWins(), row.casualTopFour()));
            facts.add(new Fact("hosting", "有效发车", "以队长身份完成 " + statistics.countHostedRounds(actor, season)
                + " 局完整计分的内战。"));
        }
        if (row.competitionGames() > 0) {
            facts.add(performance("competition", "赛事对局", row.competitionGames(), row.competitionPoints(),
                row.competitionWins(), row.competitionTopFour()));
        }
        // 模型只收到分组趋势，个人的具体名次、分数和百分比始终在站内展示。
        List<String> observations = new ArrayList<>();
        observations.add("样本范围：" + (row.competitionGames() == 0 ? "仅日常内战" :
                row.casualGames() == 0 ? "仅赛事" : "日常内战与赛事均有记录"));
        if (row.casualGames() >= 5 && row.competitionGames() >= 5) {
            double casual = (double) row.casualTopFour() / row.casualGames();
            double competition = (double) row.competitionTopFour() / row.competitionGames();
            observations.add("进入上半区的比例：" + (competition == casual ? "赛事和内战相同" :
                competition > casual ? "赛事高于内战" : "内战高于赛事"));
        } else {
            observations.add("不宜比较不同模式");
        }
        if (games >= 10) {
            List<Integer> recent = recentPlacements(actor, season);
            int half = recent.size() / 2;
            if (half >= 5) {
                long last = recent.subList(0, half).stream().filter(r -> r <= 4).count();
                long prior = recent.subList(half, half * 2).stream().filter(r -> r <= 4).count();
                observations.add("相邻等量样本中，最近进入上半区的比例" +
                    (last == prior ? "持平" : last > prior ? "上升" : "下降") + "，只能描述短期变化");
                facts.add(new Fact("trend", "近期表现", "按确认时间合并日常和赛事。最近 " + half
                    + " 局有 " + last + " 局前四，此前 " + half + " 局有 " + prior + " 局前四。"));
            }
        } else {
            observations.add("样本较少，不判断走势，建议继续记录对局");
            facts.add(new Fact("sample", "样本提示", "本赛季不足 10 局，暂不判断状态趋势。"));
        }
        return new Context("user:" + actor + ":season:" + season.id(), "analysis-v2", "赛季战绩分析", facts,
            String.join("。", observations) + "。");
    }

    private static Fact performance(String key, String title, long games, long points, long wins, long top) {
        return new Fact(key, title, games + " 局共 " + points + " 分，场均 "
            + String.format(Locale.ROOT, "%.2f", (double) points / games) + " 分。吃鸡率 "
            + percent(wins, games) + "，前四率 " + percent(top, games) + "。");
    }

    private static String percent(long n, long total) {
        return String.format(Locale.ROOT, "%.1f%%", 100.0 * n / total);
    }

    // 和个人主页口径一致。日常按发车赛季归属，赛事按对局确认时间归属。
    private List<Integer> recentPlacements(long player, Season season) {
        return db.queryForList("""
            SELECT placement FROM (
              SELECT p.`rank` AS placement, r.confirmed_at, r.id, 0 AS kind
              FROM car_round_players p
              JOIN car_rounds r ON r.id=p.round_id AND r.status='confirmed'
              JOIN season_hosted_rounds sr ON sr.round_id=r.id
              WHERE p.user_id=? AND sr.season_id=? AND p.excluded_at IS NULL AND p.`rank` IS NOT NULL
              UNION ALL
              SELECT x.`rank`, g.confirmed_at, g.id, 1
              FROM event_registrations r JOIN event_table_seats s ON s.registration_id=r.id
              JOIN event_game_results x ON x.seat_id=s.id AND x.state='confirmed'
              JOIN event_games g ON g.id=x.game_id AND g.status='confirmed'
              WHERE r.user_id=? AND g.confirmed_at >= ? AND (? IS NULL OR g.confirmed_at < ?)
            ) AS recent ORDER BY confirmed_at DESC, kind DESC, id DESC LIMIT 20
            """, Integer.class, player, season.id(), player, season.startsAt(), season.endsAt(), season.endsAt());
    }

    private Context daily(LocalDate day) {
        if (day == null) throw Problems.of(HttpStatus.BAD_REQUEST, "请选择日报日期");
        // 数据库存 UTC。对确认时间做半开区间过滤，避免跨日重复，也保留索引可用性。
        var start = day.atStartOfDay().minusHours(8);
        var end = start.plusDays(1);
        var facts = db.queryForObject("""
            WITH scores AS (
              SELECT p.user_id, r.id AS casual_game, NULL AS event_game, NULL AS event_id, p.`rank` AS placement
              FROM car_rounds r JOIN car_round_players p ON p.round_id=r.id
              WHERE r.status='confirmed' AND r.confirmed_at>=? AND r.confirmed_at<?
                AND p.excluded_at IS NULL AND p.`rank` IS NOT NULL
              UNION ALL
              SELECT r.user_id, NULL, g.id, r.event_id, x.`rank`
              FROM event_games g JOIN event_game_results x ON x.game_id=g.id AND x.state='confirmed'
              JOIN event_table_seats s ON s.id=x.seat_id JOIN event_registrations r ON r.id=s.registration_id
              WHERE g.status='confirmed' AND g.confirmed_at>=? AND g.confirmed_at<?
            )
            SELECT COUNT(DISTINCT casual_game) AS cars, COUNT(casual_game) AS casual_entries,
                   COUNT(DISTINCT event_game) AS games, COUNT(event_game) AS event_entries,
                   COUNT(DISTINCT event_id) AS events, COUNT(DISTINCT user_id) AS players,
                   COUNT(DISTINCT CASE WHEN placement=1 THEN user_id END) AS winners
            FROM scores
            """, (r, i) -> {
                long cars = r.getLong("cars"), games = r.getLong("games");
                if (cars + games == 0) throw Problems.of(HttpStatus.CONFLICT, "当天没有已确认的对局");
                long casual = r.getLong("casual_entries"), competition = r.getLong("event_entries");
                return List.of(
                    new Fact("summary", "酒馆人气", "北京时间 " + day + " 共确认 " + (cars + games)
                        + " 局，" + r.getLong("players") + " 位玩家参与，累计 " + (casual + competition) + " 人次。"),
                    new Fact("casual", "日常内战", "已确认 " + cars + " 局，共 " + casual + " 人次。"),
                    new Fact("events", "赛事动态", r.getLong("events") + " 场赛事共确认 " + games
                        + " 局，累计 " + competition + " 人次。"),
                    new Fact("winners", "吃鸡记录", "共有 " + r.getLong("winners") + " 位玩家拿过第一名。")
                );
            }, start, end, start, end);
        return new Context("day:" + day, "daily-v1", day + " 酒馆日报", facts);
    }
}
