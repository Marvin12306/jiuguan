package cn.jiuguan.ai;

import cn.jiuguan.ai.AiFacts.Context;
import cn.jiuguan.ai.AiFacts.Fact;
import cn.jiuguan.common.Problems;
import cn.jiuguan.dto.EventScoreDesk;
import cn.jiuguan.dto.EventScoreboard;
import cn.jiuguan.mapper.EventGameMapper;
import cn.jiuguan.mapper.EventMapper;
import cn.jiuguan.mapper.EventRoundScheduleMapper;
import cn.jiuguan.mapper.EventRoundScheduleMapper.Published;
import cn.jiuguan.mapper.EventStageMapper;
import cn.jiuguan.mapper.EventTableSeatMapper;
import cn.jiuguan.mapper.model.EventRankClaimRow;
import cn.jiuguan.mapper.model.EventRow;
import cn.jiuguan.service.AccountService;
import cn.jiuguan.service.EventScoreService;
import java.util.ArrayList;
import java.util.List;
import java.util.stream.Collectors;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/** 只在 AiFacts 的只读事务内调用。已确认成绩和报分进度分别处理。 */
@Component
class AiEventFacts {
    private final AccountService accounts;
    private final EventMapper events;
    private final EventScoreService scores;
    private final EventStageMapper stages;
    private final EventRoundScheduleMapper schedule;
    private final EventGameMapper games;
    private final EventTableSeatMapper seats;
    private final JdbcTemplate db;

    AiEventFacts(AccountService accounts, EventMapper events, EventScoreService scores, EventStageMapper stages,
                 EventRoundScheduleMapper schedule, EventGameMapper games, EventTableSeatMapper seats, JdbcTemplate db) {
        this.accounts = accounts;
        this.events = events;
        this.scores = scores;
        this.stages = stages;
        this.schedule = schedule;
        this.games = games;
        this.seats = seats;
        this.db = db;
    }

    Context build(long actor, long id, boolean report, String topic) {
        EventRow event = events.selectSummary(id);
        if (event == null) throw Problems.of(HttpStatus.NOT_FOUND, "赛事不存在");
        if (!accounts.canManageEvent(actor, Long.parseLong(event.organizerId())))
            throw Problems.of(HttpStatus.FORBIDDEN, "仅主办方或管理员可使用赛事助手和生成战报");
        if ("cancelled".equals(event.status()))
            throw Problems.of(HttpStatus.CONFLICT, "已取消的比赛不能生成赛事内容");
        var published = schedule.published(id);
        boolean ended = "results_public".equals(event.status()) || "completed".equals(event.status());
        if (report) return report(id, event, published, ended);
        if (ended) throw Problems.of(HttpStatus.CONFLICT, "比赛已结束，请查看赛事战报");

        String task = topic == null || topic.isBlank() ? "progress" : topic;
        String title = switch (task) {
            case "progress" -> "赛事进度";
            case "remind" -> "报分提醒";
            case "advance" -> "晋级说明";
            case "reserve" -> "递补提醒";
            default -> throw Problems.of(HttpStatus.BAD_REQUEST, "请选择有效的赛事助手功能");
        };
        var facts = new ArrayList<Fact>();
        if (published.isEmpty()) {
            facts.add(new Fact("signup", "报名进度", "参赛名额 " + event.capacity() + " 人，已报名 "
                + event.confirmed() + " 人，候补 " + event.waiting() + " 人。"));
            facts.add(new Fact("stage", "分桌状态", "draw_blocked".equals(event.status())
                ? "分桌暂未完成，请检查报名人数和赛制限制。" : "尚未公布分桌，暂不需要报分。"));
            if (task.equals("reserve")) facts.add(new Fact("queue", "候补顺序",
                "首轮分桌前，请先核对正式报名和候补名单。分桌后优先按报名顺序递补符合条件的候补。"));
            if (task.equals("advance")) facts.add(new Fact("rule", "晋级方式",
                "参赛人数和桌次尚未确定，请先核对赛程预览。实际晋级名额以分桌公布后的赛制为准。"));
        } else {
            int round = published.getLast().stageNo();
            var tables = published.stream().filter(t -> t.stageNo() == round).toList();
            if (task.equals("reserve")) {
                reserve(facts, id, event, tables);
            } else {
                // 复用计分服务的开赛、听牌、轮换屏障和团队晋级判断，不从临时名次预测赛果。
                EventScoreboard board = scores.view(id, null);
                if (task.equals("advance")) advance(facts, event, tables, board);
                else progress(facts, tables, board, task.equals("remind"));
            }
        }
        return new Context("event:" + id + ":topic:" + task, "assistant-v1", title, facts);
    }

    private void progress(List<Fact> facts, List<Published> tables, EventScoreboard board, boolean remind) {
        var desks = board.desks();
        if (desks.isEmpty()) throw Problems.of(HttpStatus.CONFLICT, "桌次已变化，请刷新后重试");
        var ids = desks.stream().map(d -> Long.valueOf(d.id())).toList();
        var reported = games.selectOpenRankClaims(ids).stream()
            .collect(Collectors.groupingBy(EventRankClaimRow::desk, Collectors.counting()));
        List<String> outstanding = new ArrayList<>(), ready = new ArrayList<>();
        int missing = 0;
        for (var desk : desks) {
            if (!desk.open()) continue;
            int left = desk.seats().size() - reported.getOrDefault(Long.valueOf(desk.id()), 0L).intValue();
            String label = "第 " + desk.number() + " 桌第 " + desk.nextGame() + " 局";
            if (left == 0 && !desk.seats().isEmpty()) ready.add(label);
            if (left > 0) {
                missing += left;
                outstanding.add(label + "还差 " + left + " 人");
            }
        }
        long complete = desks.stream().filter(EventScoreDesk::complete).count();
        long waiting = desks.stream().filter(EventScoreDesk::waitingForTables).count();
        facts.add(new Fact("progress", "本轮进度", "第 " + board.stageNo() + " 轮共 " + desks.size()
            + " 桌，" + complete + " 桌完成，" + ready.size() + " 桌待确认。开放报分的桌次还有 "
            + missing + " 人未报分。"));
        if (missing > 0) facts.add(new Fact("missing", "待报分", String.join("，", outstanding)
            + (remind ? "。请在本局结束后登记实际名次，如已登记请忽略。" : "。")));
        if (!ready.isEmpty()) facts.add(new Fact("ready", "待核对", String.join("、", ready)
            + "已报齐，请本桌队长或赛事管理人员核对确认。"));
        if (tables.getFirst().reviewDue())
            facts.add(new Fact("review", "晋级复核", "本轮已打完，请在赛事控制台复核晋级名单。"));
        if (waiting > 0) facts.add(new Fact("rotate", "智能轮换", waiting + " 桌等待换桌，全场确认后系统自动轮换。"));
        int vacant = tables.stream().mapToInt(Published::expectedPlayers).sum()
            - desks.stream().mapToInt(d -> d.seats().size()).sum();
        if (vacant > 0) facts.add(new Fact("seating", "等待入座", "还差 " + vacant + " 个席位，请先核对分桌。"));
        if (vacant == 0 && complete == 0 && desks.stream().noneMatch(EventScoreDesk::open) && waiting == 0)
            facts.add(new Fact("start", "等待开赛", "本轮尚未开放报分，请按赛程开始比赛。"));
    }

    private static void advance(List<Fact> facts, EventRow event, List<Published> tables, EventScoreboard board) {
        var stage = tables.getFirst();
        if ("final".equals(stage.kind())) {
            String condition = board.checkThreshold() != null
                ? "决赛最多 " + board.gameLimit() + " 局。累计达到 " + board.checkThreshold()
                  + " 分听牌，之后单局第一可提前结束决赛。"
                : board.pointsThreshold() != null ? "有选手达到 " + board.pointsThreshold() + " 分后结算。"
                : "本轮共 " + board.gameLimit() + " 局。";
            facts.add(new Fact("final", "决赛规则", condition + (event.teamSize() != null
                ? "按战队总分排名，最终名次以公示为准。" : "最终名次以公示为准。")));
            return;
        }
        Integer quota = board.qualifyingPlaces();
        boolean teams = Boolean.TRUE.equals(event.advanceByTeamScore());
        String rule;
        if (quota != null) {
            rule = teams ? "按战队总积分取前 " + quota + " 队，整队晋级。"
                : "按全场个人总积分取前 " + quota + " 名。";
        } else {
            boolean uniform = tables.stream().allMatch(t -> t.advanceCount() == stage.advanceCount());
            rule = (uniform ? "每桌取前 " + stage.advanceCount() + " 名" : "按各桌公布的名额晋级")
                + "，共 " + tables.stream().mapToInt(Published::advanceCount).sum() + " 人晋级。";
        }
        facts.add(new Fact("rule", "晋级方式", "第 " + stage.stageNo() + " 轮" + rule));
        if (quota != null && quota > 0 && board.leaderboard().size() >= quota) {
            var rows = board.leaderboard();
            int line = rows.get(quota - 1).points();
            String next = rows.size() <= quota ? "" : "，下一位 " + rows.get(quota).points() + " 分";
            facts.add(new Fact("line", "暂列分数线", "已确认成绩中，当前第 " + quota
                + " 名为 " + line + " 分" + next + "。各桌局数可能不同，暂列名次不代表最终晋级。"));
        }
        facts.add(new Fact("check", "核对事项", stage.reviewDue()
            ? "本轮需主办方复核并确认晋级后，才会生成下一轮分桌。"
            : "同分按本场赛制处理，请以系统公布的晋级名单为准。"));
    }

    private void reserve(List<Fact> facts, long id, EventRow event, List<Published> tables) {
        int round = tables.getFirst().stageNo();
        if (round == 1) {
            facts.add(new Fact("waiting", "首轮候补", "当前候补 " + event.waiting() + " 人。"
                + (seats.hasWaitlistedCandidate(id) ? "按报名顺序使用符合条件的候补。" : "当前没有符合条件的候补。")));
        } else if (Boolean.TRUE.equals(event.advanceByTeamScore())) {
            facts.add(new Fact("teams", "整队晋级", "第 " + round + " 轮按团队晋级，不能单独替换某位队员。"));
            return;
        } else {
            Long prior = stages.selectCompletedId(id, round - 1);
            Long draw = db.queryForObject("""
                SELECT d.id FROM event_draws d JOIN event_stages s ON s.id=d.stage_id
                WHERE s.event_id=? AND s.stage_no=? AND d.status='published'
                """, Long.class, id, round);
            int eligible = prior == null ? 0 : seats.selectEliminatedCandidates(prior, draw).size();
            facts.add(new Fact("eligible", "晋级后递补", "第 " + round + " 轮有 " + eligible
                + " 位符合当前意向及资格要求的淘汰选手，按上轮全场总积分和同分规则顺延。"));
            facts.add(new Fact("fallback", "后备人选", "无人可递补时，再核对管理方直接添加或已接受邀请的替补。"));
        }
        var unopened = tables.stream().filter(t -> t.reportedGames() == 0)
            .map(t -> "第 " + t.tableNo() + " 桌").toList();
        facts.add(new Fact("limit", "报分限制", unopened.isEmpty()
            ? "本轮所有桌都已开始报分，不能再补位。"
            : "只允许在本桌开始报分前办理补位。" + String.join("、", unopened)
                + "尚未开始报分，请先核对席位和参赛意愿。"));
    }

    private Context report(long id, EventRow event, List<Published> published, boolean ended) {
        var rounds = published.stream().filter(t -> "completed".equals(t.status())).toList();
        if (rounds.isEmpty()) throw Problems.of(HttpStatus.CONFLICT, "首轮结算后才可生成战报");
        int round = rounds.getLast().stageNo();
        Long stage = stages.selectCompletedId(id, round);
        var tables = rounds.stream().filter(t -> t.stageNo() == round).toList();
        int count = (ended ? rounds : tables).stream().mapToInt(Published::confirmedGames).sum();
        if (count == 0 || stage == null) throw Problems.of(HttpStatus.CONFLICT, "暂无已结算的轮次成绩");
        var facts = new ArrayList<Fact>();
        String title = ended ? "全场赛事战报" : "第 " + round + " 轮战报";
        facts.add(new Fact("summary", "赛果概览", (ended ? "全场完成 " + round + " 轮"
            : "第 " + round + " 轮完成 " + tables.size() + " 桌") + "，共确认 " + count + " 局。"));
        boolean team = ended ? event.teamSize() != null : Boolean.TRUE.equals(event.advanceByTeamScore());
        if (!ended) {
            int qualified = stages.selectSettledQualifiers(stage).size();
            String names = team ? (qualified / event.teamSize()) + " 支战队" : qualified + " 名选手";
            facts.add(new Fact("qualified", "晋级结果", "本轮共有 " + names + " 晋级，以下一轮分桌为准。"));
        }
        if (team) {
            // 直接采用项目的团队晋级及同分排序，不对成员的个人名次做二次排名。
            var ranking = stages.liveTeamPoints(stage);
            if (!ranking.isEmpty()) facts.add(new Fact("podium", ended ? "决赛战队积分" : "本轮战队积分",
                "按战队排名，领先的 " + Math.min(3, ranking.size()) + " 队依次获得 "
                    + ranking.stream().limit(3).map(r -> r.points() + " 分").collect(Collectors.joining("、")) + "。"));
        } else if (ended) {
            var ranking = stages.selectFinalResults(id);
            if (!ranking.isEmpty()) facts.add(new Fact("podium", "决赛成绩",
                ranking.stream().filter(r -> r.rank() <= 3).map(r -> "第 " + r.rank() + " 名 " + r.points()
                    + " 分").collect(Collectors.joining("，")) + "。"));
        }
        var highlight = db.queryForObject("""
            SELECT MAX(wins) FROM (
              SELECT SUM(x.`rank`=1) AS wins FROM event_draws d JOIN event_tables t ON t.draw_id=d.id
              JOIN event_games g ON g.table_id=t.id AND g.status='confirmed'
              JOIN event_game_results x ON x.game_id=g.id AND x.state='confirmed'
              JOIN event_table_seats s ON s.id=x.seat_id
              WHERE d.stage_id=? AND d.status='published' GROUP BY s.registration_id
            ) AS counts
            """, Integer.class, stage);
        if (highlight != null && highlight > 0) facts.add(new Fact("high", "单局亮点",
            (ended ? "决赛" : "本轮") + "个人最多拿到 " + highlight + " 次单局第一。"));
        return new Context("event:" + id + (ended ? ":final" : ":round:" + round), "report-v1", title, facts);
    }
}
