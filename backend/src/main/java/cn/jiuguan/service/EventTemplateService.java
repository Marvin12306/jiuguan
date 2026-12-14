package cn.jiuguan.service;

import cn.jiuguan.common.Problems;
import cn.jiuguan.dto.EventTemplate;
import cn.jiuguan.dto.EventTemplateCreate;
import cn.jiuguan.entity.EventRuleTemplate;
import cn.jiuguan.mapper.AppUserMapper;
import cn.jiuguan.mapper.EventRuleTemplateMapper;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 赛制模板：平台内置模板加玩家自建模板。
 *
 * <p>自建模板不允许和已有模板参数完全相同——重复的赛制对玩家没有意义，
 * 建的时候直接拒绝并告诉用户和哪个重了。
 */
@Service
public class EventTemplateService {
    private final EventRuleTemplateMapper templates;
    private final AppUserMapper users;
    private final AccountService accounts;

    public EventTemplateService(EventRuleTemplateMapper templates, AppUserMapper users, AccountService accounts) {
        this.templates = templates;
        this.users = users;
        this.accounts = accounts;
    }

    public List<EventTemplate> list(String authorization) {
        long user = authorization == null ? 0 : accounts.requirePlayer(authorization).id();
        return templates.selectVisible(user);
    }

    @Transactional
    public EventTemplate create(EventTemplateCreate input, String authorization) {
        long owner = accounts.requireGameId(authorization).id();
        String teamMode = input.teamMode() == null ? "individual" : input.teamMode();
        Integer teamSize = input.teamSize();
        if (teamMode.equals("individual") ? teamSize != null : teamSize == null)
            throw invalid("请选择有效的参赛模式和每队人数");
        if (input.singleTable() && teamSize != null && !List.of(2, 4).contains(teamSize))
            throw invalid("8 人单桌赛只支持每队 2 人或 4 人");
        Boolean together = teamSize == null ? null : Boolean.TRUE.equals(input.teammatesTogether());
        boolean teamAdvancement = teamSize != null && !input.singleTable()
            && !Boolean.FALSE.equals(input.advanceByTeamScore());
        if (teamSize != null && !List.of(2, 4).contains(teamSize))
            throw invalid("团队晋级采用 8 人桌，每队须为 2 人或 4 人");

        boolean check = input.finalKind().equals("check_bo5");
        boolean fixed = !input.finalKind().equals("points_threshold");
        Integer finalGames = check ? Integer.valueOf(5) : input.finalGames();
        Integer checkThreshold = check
            ? (input.checkThreshold() == null ? Integer.valueOf(16) : input.checkThreshold())
            : null;
        String totals = input.advanceTotals();
        if (input.singleTable() && (totals != null || input.advancePerTable() != null))
            throw invalid("单桌赛无需设置晋级名额");
        Integer capacity = input.suggestedCapacity();
        if (capacity != null && (totals == null || capacity < 16 || capacity > 256 || capacity % 8 != 0))
            throw invalid("全场积分赛的建议人数须为 16 到 256 之间的 8 的倍数");
        if (totals != null) {
            if (input.advancePerTable() != null) throw invalid("每桌晋级与全场总积分晋级只能选择一种");
            totals = totals.replace('，', ',').replaceAll("\\s*,\\s*", ",").strip();
            if (totals.length() > 128 || !totals.matches("[1-9][0-9]{0,2}(,[1-9][0-9]{0,2})*"))
                throw invalid("请用逗号分隔各轮晋级人数，例如 16,8");
            int previous = capacity == null ? 256 : capacity;
            for (String part : totals.split(",")) {
                int quota = Integer.parseInt(part);
                if (quota >= previous || quota % 8 != 0)
                    throw invalid("各轮晋级人数须逐轮递减且为 8 的倍数");
                previous = quota;
            }
            if (previous != 8) throw invalid("最后一轮须晋级 8 人进入决赛");
        }
        if ((fixed ? finalGames == null : input.finalThreshold() == null)
                || !input.singleTable() && (input.regularGames() == null || (totals == null && input.advancePerTable() == null)))
            throw invalid("请填写所选赛制需要的局数、晋级人数或决赛积分");
        if (!input.singleTable() && totals == null && !List.of(1, 2, 4).contains(input.advancePerTable()))
            throw invalid("当前八人决赛支持每桌前 1、2 或 4 名晋级");

        int regular = input.singleTable() ? (fixed ? finalGames : 1) : input.regularGames();
        Integer frequency = input.rotationEvery();
        if (frequency != null) {
            if (totals == null || frequency < 1 || frequency >= regular)
                throw invalid("智能轮换仅适用于全场总积分赛，换桌间隔须大于零且小于常规轮局数");
            if (Boolean.TRUE.equals(together) || teamSize != null && !teamAdvancement)
                throw invalid("团队轮换须允许队友分桌并按团队总分晋级");
        }
        Integer advance = input.singleTable() ? null : input.advancePerTable();
        // check 赛制在库里存成 fixed_games + 5 局，靠 check_threshold 区分。
        String storedKind = check ? "fixed_games" : input.finalKind();
        Integer storedGames = fixed ? finalGames : null;
        Integer storedThreshold = fixed ? null : input.finalThreshold();

        // 锁住创建者，让同一个人并发建模板时判重串行化。
        users.selectIdForUpdate(owner);
        String duplicate = templates.selectDuplicateTitle(owner, input.singleTable(), regular, advance, totals, frequency,
            storedKind, storedGames, storedThreshold, checkThreshold, teamMode, teamSize, together, teamAdvancement);
        if (duplicate != null)
            throw Problems.of(HttpStatus.CONFLICT, "已存在该赛制 - " + duplicate);

        var template = new EventRuleTemplate();
        template.setCode("custom_" + UUID.randomUUID());
        template.setVersion(1);
        template.setTitle(input.title().strip());
        template.setRegularGames(regular);
        template.setAdvancePerTable(advance);
        template.setAdvanceTotals(totals);
        template.setSuggestedCapacity(capacity);
        template.setRotationEvery(frequency);
        template.setFinalKind(storedKind);
        template.setFinalGames(storedGames);
        template.setFinalThreshold(storedThreshold);
        template.setSingleTable(input.singleTable());
        template.setSourceUrl("");
        template.setOwnerId(owner);
        template.setCheckThreshold(checkThreshold);
        template.setTeamMode(teamMode);
        template.setTeamSize(teamSize);
        template.setTeammatesTogether(together);
        template.setAdvanceByTeamScore(teamAdvancement);
        templates.insert(template);
        return allowed(template.getId(), owner);
    }

    /** 只能用平台模板或自己的模板。 */
    public EventTemplate allowed(long id, long owner) {
        EventTemplate template = templates.selectAllowed(id, owner);
        if (template == null) throw invalid("请选择有效赛制");
        return template;
    }

    /**
     * 团队赛能否一路晋级到八人决赛：每轮人数都要能整除 8 和每队人数。
     * 纯计算，不碰数据库。
     */
    public static boolean canReachTeamFinal(int players, int advance, int members) {
        while (players > 8) {
            if (players % 8 != 0) return false;
            players = players / 8 * advance;
            if (players % members != 0) return false;
        }
        return players == 8;
    }

    /** 个人赛能否一路晋级到八人决赛：每轮每桌晋级人数不能少于桌数。 */
    public static boolean canReachFinal(int size, int advance) {
        int count = size;
        while (count > 8) {
            int tables = (count + 7) / 8;
            if (count / tables <= advance) return false;
            count = tables * advance;
        }
        return count == 8;
    }

    private static org.springframework.web.server.ResponseStatusException invalid(String message) {
        return Problems.of(HttpStatus.BAD_REQUEST, message);
    }
}
