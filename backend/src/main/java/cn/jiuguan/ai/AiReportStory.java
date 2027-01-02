package cn.jiuguan.ai;

import cn.jiuguan.ai.AiFacts.Fact;
import cn.jiuguan.mapper.EventStageMapper;
import cn.jiuguan.mapper.model.EventRow;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/** 名次取结算结果。单局故事只看最近已结算的一轮，按局号串起来，换桌不打断战绩。 */
@Component
class AiReportStory {
    private final JdbcTemplate db;
    private final EventStageMapper stages;

    AiReportStory(JdbcTemplate db, EventStageMapper stages) {
        this.db = db;
        this.stages = stages;
    }

    private record Game(int number, int rank) {}
    private record Player(long id, String name, boolean anonymous, String team, int table,
                          int tablePlace, int overall, int points, List<Game> games) {
        String display(AiStory story) { return story.player(id, name, anonymous); }
        int wins() { return (int) games.stream().filter(g -> g.rank() == 1).count(); }
    }
    private record Place(int rank, String name, int points, long games, String members) {}

    AiStory build(long eventId, EventRow event, long stage, int round, boolean ended, List<Fact> facts) {
        var story = new AiStory();
        boolean team = ended ? event.teamSize() != null : Boolean.TRUE.equals(event.advanceByTeamScore());
        String title = "🏆 旅行者小酒馆 · " + story.label(event.title())
            + (ended ? "战报" : " 第 " + round + " 轮战报");
        story.add("title", title, facts.stream().filter(f -> f.key().equals("summary") || f.key().equals("qualified"))
            .map(Fact::text).collect(Collectors.joining("\n")));
        story.hint(ended ? "全场已结束，回顾决赛" : "赛事仍在进行，只回顾已结算的晋级轮，不得谈夺冠或奖项");
        story.quip(ended ? "老板把账本往吧台上一摊，今天先不算酒钱，给大伙儿算算积分！"
            : "老板刚擦完桌子，下一轮的客人就要入座了。先翻翻这轮的积分账本！");

        var players = players(stage);
        var places = new ArrayList<Place>();
        if (team) {
            // liveTeamPoints.games 是队员出场人次。同一局队友可能同桌，也可能分桌。
            for (var row : stages.liveTeamPoints(stage).stream().limit(3).toList()) {
                var members = players.values().stream().filter(p -> row.name().equals(p.team())).toList();
                long games = members.stream().flatMap(p -> p.games().stream()).map(Game::number).distinct().count();
                String names = members.stream().map(p -> p.display(story)).collect(Collectors.joining("、"));
                places.add(new Place(places.size() + 1, story.label(row.name()), row.points(), games, names));
            }
        } else if (ended) {
            // 听牌后吃鸡可以直接获胜，不能用积分重新排决赛名次。
            for (var row : stages.selectFinalResults(eventId)) {
                if (row.rank() > 3) continue;
                var p = players.get(Long.valueOf(row.playerId()));
                if (p != null) places.add(new Place(row.rank(), p.display(story), row.points(), p.games().size(), ""));
            }
        } else {
            players.values().stream().filter(p -> p.overall() > 0 && p.overall() <= 3)
                .sorted(Comparator.comparingInt(Player::overall))
                .forEach(p -> places.add(new Place(p.overall(), p.display(story), p.points(), p.games().size(), "")));
            if (places.isEmpty()) {
                // 按桌晋级没有全场名次，不把不同桌的选手排在同一张榜上。
                var leaders = players.values().stream().filter(p -> p.tablePlace() == 1)
                    .sorted(Comparator.comparingInt(Player::table)).toList();
                if (!leaders.isEmpty()) story.add("tables", leaders.size() > 4 ? "🎲 本轮头名 · 前四桌" : "🎲 本轮各桌头名",
                    leaders.stream().limit(4).map(p -> "第 " + p.table() + " 桌 · " + p.display(story)
                        + "，" + p.games().size() + " 局 " + p.points() + " 分").collect(Collectors.joining("\n")));
            }
        }
        if (!places.isEmpty()) podium(story, places, team, ended, facts);
        highlights(story, players.values(), ended, facts);
        return story;
    }

    private static void podium(AiStory story, List<Place> places, boolean team, boolean ended, List<Fact> facts) {
        String scope = ended ? "决赛" : "本轮";
        String unit = team ? "战队" : "个人";
        facts.add(new Fact("podium", scope + unit + "积分", scope + unit + "积分按结算名次列出，"
            + places.stream().map(p -> "第 " + p.rank() + " 名 " + p.points() + " 分").collect(Collectors.joining("，")) + "。"));
        String[] medals = {"", "🥇 冠军", "🥈 亚军", "🥉 季军"};
        for (var p : places) {
            String heading = ended ? medals[p.rank()] + (team ? "战队" : "") : "本轮" + unit + "第 " + p.rank() + " 名";
            String text = scope + (p.games() > 0 ? " " + p.games() + " 局，" : "，") + "总分 " + p.points() + " 分";
            if (p.rank() == 2 && places.getFirst().rank() == 1) {
                int gap = places.getFirst().points() - p.points();
                String first = ended ? "冠军" : "本轮头名";
                if (gap == 0) {
                    text += "，与" + first + "同分，按赛制位列第二";
                    story.hint("榜首和次席积分相同");
                    story.quip("老板把算盘拨了好几遍，还真是同分！这回得请赛制出来分个先后。");
                } else if (gap > 0) {
                    text += "，与" + first + (gap <= 3 ? "仅差 " : "相差 ") + gap + " 分";
                    if (gap <= 3) {
                        story.hint("榜首与次席分差很小");
                        story.quip("积分咬得这么紧，老板都得把账本凑到鼻尖上，才敢报出名次！");
                    }
                } else {
                    text += "，积分高于" + first + "，名次以赛果公示为准";
                }
            }
            String members = p.members().isBlank() ? "" : "\n出场队员 · " + p.members();
            story.add("place" + p.rank(), heading + " · " + p.name(), text + "。" + members);
        }
    }

    private record Run(Player player, int rank, int start, int length) {
        boolean comeback() {
            var opener = player.games().getFirst();
            return start == 2 && opener.number() == 1 && opener.rank() == 8;
        }
        boolean featured() { return rank == 1 ? comeback() : rank == 7; }
        boolean beats(Run best) {
            if (best == null) return true;
            return featured() == best.featured() ? length > best.length() : featured();
        }
    }

    private static void highlights(AiStory story, Collection<Player> players, boolean ended, List<Fact> facts) {
        Run wins = null, repeat = null;
        Player most = null;
        for (var player : players) {
            if (most == null || player.wins() > most.wins()) most = player;
            int rank = 0, previous = 0, length = 0;
            for (var game : player.games()) {
                length = game.rank() == rank && game.number() == previous + 1 ? length + 1 : 1;
                rank = game.rank();
                previous = game.number();
                if (length < 2) continue;
                var run = new Run(player, rank, previous - length + 1, length);
                if (rank == 1 && run.beats(wins)) wins = run;
                if (rank != 1 && run.beats(repeat)) repeat = run;
            }
        }
        String scope = ended ? "决赛" : "本轮";
        if (most != null && most.wins() > 0) {
            facts.add(new Fact("high", "单局亮点", scope + "个人最多拿到 " + most.wins() + " 次单局第一。"));
            String text;
            if (wins != null) {
                text = wins.player().display(story)
                    + (wins.comeback() ? " 在" + scope + "首局拿到第八，随后" : " 从" + scope + "第 " + wins.start() + " 局起")
                    + "连续 " + wins.length() + " 局吃鸡"+(wins.comeback()?"，上演绝境翻盘！":"！");
                story.hint(wins.comeback() ? "有选手从开局垫底到连续吃鸡" : "有选手连续吃鸡");
                if (wins.comeback()) story.quip("老板刚想给逆风的客人端碗热汤，转身就听见后厨喊，鸡又不够了！");
            } else {
                text = most.display(story) + " 在" + scope + "打了 " + most.games().size() + " 局，吃鸡 " + most.wins() + " 次！";
                if (most.wins() > 1) story.hint("有选手多次吃鸡");
            }
            story.add("highlight", "🔥 本场高光", text);
        }
        if (repeat != null) {
            story.add("encore", "🎭 本场节目效果", repeat.player().display(story) + " 从" + scope + "第 "
                + repeat.start() + " 局起连续 " + repeat.length() + " 局拿到第" + "一二三四五六七八".charAt(repeat.rank() - 1)
                + (repeat.rank()==7 ? "名，主打一个情绪稳定。" : "名。老板差点把这把椅子改成专座。"));
            story.hint("有选手连续多局拿到相同名次");
        }
    }

    private Map<Long, Player> players(long stage) {
        var players = new LinkedHashMap<Long, Player>();
        db.query("""
            SELECT u.id, IF(u.leaderboard_anonymous OR u.status<>'active' OR NOT COALESCE(p.is_visible,TRUE),
                            NULL, u.display_name) AS nickname,
                   team.name AS team_name, t.table_no, st.table_place, st.overall_place, st.stage_points,
                   g.game_no, x.`rank`
            FROM event_draws d JOIN event_tables t ON t.draw_id=d.id
            JOIN event_games g ON g.table_id=t.id AND g.status='confirmed'
            JOIN event_game_results x ON x.game_id=g.id AND x.state='confirmed'
            JOIN event_table_seats s ON s.id=x.seat_id
            JOIN event_registrations r ON r.id=s.registration_id
            JOIN app_users u ON u.id=r.user_id
            LEFT JOIN player_achievement_presentation p ON p.user_id=u.id
            LEFT JOIN event_teams team ON team.id=r.team_id
            LEFT JOIN event_stage_standings st ON st.stage_id=d.stage_id AND st.registration_id=r.id AND st.score_revision=1
            WHERE d.stage_id=? AND d.status='published'
            ORDER BY r.id, g.game_no
            """, row -> {
                long id = row.getLong("id");
                Player player = players.get(id);
                if (player == null) {
                    String name = row.getString("nickname");
                    player = new Player(id, name, name == null, row.getString("team_name"),
                        row.getInt("table_no"), row.getInt("table_place"), row.getInt("overall_place"),
                        row.getInt("stage_points"), new ArrayList<>());
                    players.put(id, player);
                }
                player.games().add(new Game(row.getInt("game_no"), row.getInt("rank")));
            }, stage);
        return players;
    }
}
