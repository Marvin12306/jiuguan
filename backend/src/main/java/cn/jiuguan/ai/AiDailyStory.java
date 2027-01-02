package cn.jiuguan.ai;

import cn.jiuguan.common.Problems;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDate;
import java.util.*;
import java.util.function.Predicate;
import java.util.function.ToIntFunction;
import java.util.stream.Collectors;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/** 日报的总数、个人记录和同桌交手共用北京时间当天的确认明细。 */
@Component
final class AiDailyStory {
    private final JdbcTemplate db;

    AiDailyStory(JdbcTemplate db) { this.db = db; }

    // 发车单独计一行，防止一局按人数重复计数。优先采用结算时的队长快照，兼容建季前的对局。
    private static final String DAILY = """
        WITH scores AS (
          SELECT 'car' AS kind, r.id AS game_id, r.confirmed_at, NULL AS event_id,
                 p.user_id, p.`rank` AS placement, COALESCE(h.captain_id,r.confirmed_by,c.captain_id) AS captain
          FROM car_rounds r JOIN car_round_players p ON p.round_id=r.id
          JOIN car_sessions c ON c.id=r.car_id LEFT JOIN season_hosted_rounds h ON h.round_id=r.id
          WHERE r.status='confirmed' AND r.confirmed_at>=? AND r.confirmed_at<?
            AND p.excluded_at IS NULL AND p.`rank` IS NOT NULL
          UNION ALL
          SELECT 'event', g.id, g.confirmed_at, r.event_id, r.user_id, x.`rank`, NULL
          FROM event_games g JOIN event_game_results x ON x.game_id=g.id AND x.state='confirmed'
          JOIN event_table_seats s ON s.id=x.seat_id JOIN event_registrations r ON r.id=s.registration_id
          JOIN events e ON e.id=r.event_id AND e.status<>'cancelled'
          WHERE g.status='confirmed' AND g.confirmed_at>=? AND g.confirmed_at<? AND x.`rank` IS NOT NULL
        ), activity AS (
          SELECT kind, game_id, confirmed_at, event_id, user_id, placement FROM scores
          UNION ALL
          SELECT 'host', game_id, confirmed_at, NULL, captain, 0 FROM scores WHERE kind='car'
          GROUP BY game_id, confirmed_at, captain HAVING COUNT(DISTINCT placement)=8
        )
        SELECT a.*, IF(u.leaderboard_anonymous OR u.status<>'active' OR NOT COALESCE(p.is_visible,TRUE),
                       NULL,u.display_name) AS nickname,
               u.status='active' AND COALESCE(p.is_visible,TRUE) AS publish,
               NOT COALESCE(d.hide_crown,FALSE) AS show_crown,
               driver.user_id IS NULL AS show_driver,
               COALESCE(p.primary_visible,TRUE) AND wins.user_id IS NULL AS show_wins,
               COALESCE(p.primary_visible,TRUE) AND eighths.user_id IS NULL AS show_eighths,
               x.holder_id IS NOT NULL AS defended
        FROM activity a JOIN app_users u ON u.id=a.user_id
        LEFT JOIN player_achievement_presentation p ON p.user_id=u.id
        LEFT JOIN crown_display d ON d.user_id=u.id
        LEFT JOIN player_achievement_visibility driver ON driver.user_id=u.id AND driver.achievement='goldenDriver'
        LEFT JOIN player_achievement_visibility wins ON wins.user_id=u.id AND wins.achievement='wins'
        LEFT JOIN player_achievement_visibility eighths ON eighths.user_id=u.id AND eighths.achievement='eighths'
        LEFT JOIN crown_game cg ON a.placement=1 AND cg.source_kind=a.kind AND cg.source_id=a.game_id AND NOT cg.voided
        LEFT JOIN crown_change x ON x.season_id=cg.season_id AND x.seq=cg.seq AND x.kind='DEFEND'
          AND x.holder_id=a.user_id AND x.occurred_at>=? AND x.occurred_at<?
        ORDER BY a.confirmed_at, a.kind, a.game_id, a.user_id
        """;

    private static final class Player {
        final long id;
        final String name;
        final boolean publish, crown, driver, wins, eighths;
        int games, defenses, hosted, firsts, streak, best;

        Player(ResultSet r) throws SQLException {
            id = r.getLong("user_id");
            name = r.getString("nickname");
            publish = r.getBoolean("publish");
            crown = r.getBoolean("show_crown");
            driver = r.getBoolean("show_driver");
            wins = r.getBoolean("show_wins");
            eighths = r.getBoolean("show_eighths");
        }

        String label(AiStory story) { return story.player(id, name, name == null); }
    }

    private record Game(String kind, long id) {}
    private record Seat(Player player, int rank) {}
    private record Pair(Player a, Player b) {}
    private static final class Duel {
        int games, aheadA, aheadB;
        int gap() { return Math.abs(aheadA - aheadB); }
    }

    AiStory build(LocalDate day, List<AiFacts.Fact> facts) {
        var start = day.atStartOfDay().minusHours(8);
        var end = start.plusDays(1);
        var players = new TreeMap<Long,Player>();
        var tables = new LinkedHashMap<Game,List<Seat>>();
        var events = new HashSet<Long>();
        db.query(DAILY, r -> {
            long id = r.getLong("user_id");
            Player player = players.get(id);
            if (player == null) {
                player = new Player(r);
                players.put(id, player);
            }
            String kind = r.getString("kind");
            if ("host".equals(kind)) {
                player.hosted++;
                return;
            }
            if ("event".equals(kind)) events.add(r.getLong("event_id"));
            int rank = r.getInt("placement");
            player.games++;
            if (rank == 1) player.firsts++;
            if (r.getBoolean("defended")) player.defenses++;
            player.streak = rank == 8 ? player.streak + 1 : 0;
            player.best = Math.max(player.best, player.streak);
            Game game = new Game(kind, r.getLong("game_id"));
            tables.computeIfAbsent(game, ignored -> new ArrayList<>()).add(new Seat(player, rank));
        }, start, end, start, end, start, end);
        if (tables.isEmpty()) throw Problems.of(HttpStatus.CONFLICT, "当天没有已确认的对局");

        var all = players.values();
        long people = all.stream().filter(p -> p.games > 0).count();
        long winners = all.stream().filter(p -> p.firsts > 0).count();
        long entries = all.stream().mapToLong(p -> p.games).sum();
        long cars = tables.keySet().stream().filter(g -> g.kind().equals("car")).count();
        long casual = tables.entrySet().stream().filter(e -> e.getKey().kind().equals("car"))
            .mapToLong(e -> e.getValue().size()).sum();
        long games = tables.size() - cars;
        facts.add(new AiFacts.Fact("summary", "酒馆人气", "北京时间 " + day + " 共确认 " + tables.size()
            + " 局，" + people + " 位玩家参与，累计 " + entries + " 人次。"));
        facts.add(new AiFacts.Fact("casual", "日常内战", "已确认 " + cars + " 局，共 " + casual + " 人次。"));
        facts.add(new AiFacts.Fact("events", "赛事动态", events.size() + " 场赛事共确认 " + games
            + " 局，累计 " + (entries - casual) + " 人次。"));
        facts.add(new AiFacts.Fact("winners", "吃鸡记录", "共有 " + winners + " 位玩家拿过第一名。"));

        var story = new AiStory();
        var intro = new StringJoiner("\n");
        if (cars > 0) intro.add("日常内战开了 " + cars + " 局，累计 " + casual + " 人次上车。");
        if (games > 0) intro.add(events.size() + " 场赛事共战 " + games + " 局，累计 " + (entries - casual) + " 人次参赛。");
        if (cars > 0 && games > 0) intro.add("全馆共 " + people + " 位玩家入座，合计 " + entries + " 人次。");
        story.add("title", "🍺 旅行者小酒馆日报 · " + day, intro.toString());
        story.hint(games == 0 ? "今天酒馆里开了内战" : cars == 0 ? "今天的主角是赛事" : "内战和赛事都很热闹");

        int defended = award(story, all, "king", "👑 今日酒馆之王", p -> p.defenses, p -> p.crown, "成功卫冕");
        int hosted = award(story, all, "driver", "🚗 今日劳模车夫", p -> p.hosted, p -> p.driver, "有效发车");
        int won = award(story, all, "winner", "🏆 今日吃鸡王", p -> p.firsts, p -> p.wins, "吃鸡");
        int streak = award(story, all, "star", "🌠 今日最亮的星", p -> p.best >= 3 ? p.best : 0, p -> p.eighths, null);
        boolean rivals = rivals(story, tables.values());
        if (defended > 0) story.hint("王冠有人守住了");
        if (hosted > 1) story.hint("有热心车夫多次发车");
        if (won > 1) story.hint("有人反复吃鸡");
        if (streak > 0) story.hint("有常客接连垫底，请温和鼓励");
        if (rivals) story.hint("老对手又在同桌相逢");
        story.quip(streak > 0 ? "提前回来的朋友，替我看会儿店。下局换我守柜台，你去把鸡端回来！"
            : rivals ? "明天还给老对手留邻座吗？老板先把两把椅子摆好了。"
            : defended > 0 ? "王冠擦亮了，挑战书就放在吧台。明天谁来签个名？"
            : hosted > 1 ? "车夫辛苦了，明天上车的朋友记得帮忙喊声人齐啦！"
            : "今晚酒馆打烊，明天照常开桌。谁先到，谁帮老板洗牌！");
        return story;
    }

    // 先确定最高次数，再按展示权限筛选，避免隐藏榜首后把次名写成冠军。
    private static int award(AiStory story, Collection<Player> players, String key, String title,
                             ToIntFunction<Player> count, Predicate<Player> allowed, String verb) {
        int high = players.stream().mapToInt(count).max().orElse(0);
        if (high == 0) return 0;
        var leaders = players.stream().filter(p -> count.applyAsInt(p) == high).toList();
        var visible = leaders.stream().filter(p -> p.publish && allowed.test(p)).toList();
        if (visible.isEmpty()) return 0;
        String names = visible.stream().limit(3).map(p -> p.label(story)).collect(Collectors.joining("、"));
        if (visible.size() > 3) names += " 等 " + visible.size() + " 位酒客";
        String result = verb != null ? verb + " " + high + " 次"
            : high == 3 ? "达成三连八" : "连续 " + high + " 局拿到第八名";
        story.add(key, title, names + (leaders.size() > 1 ? " 并列，" : " ") + (visible.size() > 1 ? "各自" : "") + result + "。");
        return high;
    }

    private static boolean rivals(AiStory story, Collection<List<Seat>> tables) {
        var duels = new LinkedHashMap<Pair,Duel>();
        // 同桌按用户编号升序读入。只比较这一桌的有效名次，避免把同一赛事的不同桌算成相遇。
        for (var table : tables) {
            for (int i = 0; i < table.size(); i++) {
                var a = table.get(i);
                if (!a.player().publish) continue;
                for (int j = i + 1; j < table.size(); j++) {
                    var b = table.get(j);
                    if (!b.player().publish || a.player() == b.player()) continue;
                    var duel = duels.computeIfAbsent(new Pair(a.player(), b.player()), ignored -> new Duel());
                    duel.games++;
                    if (a.rank() < b.rank()) duel.aheadA++;
                    if (b.rank() < a.rank()) duel.aheadB++;
                }
            }
        }
        var best = duels.values().stream().filter(d -> d.games >= 2)
            .min(Comparator.comparingInt((Duel d) -> -d.games).thenComparingInt(Duel::gap)).orElse(null);
        if (best == null) return false;
        var pairs = duels.entrySet().stream().filter(e -> e.getValue().games == best.games && e.getValue().gap() == best.gap()).toList();
        var pair = pairs.getFirst().getKey();
        String a = pair.a().label(story), b = pair.b().label(story);
        String tie = pairs.size() > 1 ? "有 " + pairs.size() + " 组并列，来看看这一组。\n" : "";
        story.add("rivals", "⚔️ 今日宿敌", tie + a + " 和 " + b + " 同桌 " + best.games + " 局，"
            + a + " 领先 " + best.aheadA + " 次，" + b + " 领先 " + best.aheadB + " 次。");
        return true;
    }
}
