package cn.jiuguan.service;

import cn.jiuguan.common.Player;
import cn.jiuguan.common.Problems;
import cn.jiuguan.dto.ModerationCaseView;
import cn.jiuguan.dto.ModerationOpened;
import cn.jiuguan.dto.ModerationSubmit;
import cn.jiuguan.dto.ModerationTransition;
import cn.jiuguan.entity.ModerationCase;
import cn.jiuguan.mapper.AuditEventMapper;
import cn.jiuguan.mapper.ModerationCaseMapper;
import cn.jiuguan.mapper.model.ModerationCaseRow;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Objects;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** 举报与成绩异议工单：玩家提交与查看、运营处理。 */
@Service
public class ModerationService {
    /** 只有赛事已经开始录分才允许提成绩异议。 */
    private static final List<String> APPEALABLE_EVENT_STATUS = List.of("running", "results_public", "completed");
    private static final List<String> OPEN_STATUS = List.of("pending", "investigating");
    private static final List<String> TERMINAL_STATUS = List.of("resolved", "dismissed");
    private static final List<String> QUEUE_STATUS_FILTER =
        List.of("", "pending", "investigating", "resolved", "dismissed");
    private static final List<String> QUEUE_KIND_FILTER = List.of("", "content_report", "result_appeal");

    private final ModerationCaseMapper cases;
    private final AuditEventMapper audits;
    private final AccountService accounts;

    public ModerationService(ModerationCaseMapper cases, AuditEventMapper audits, AccountService accounts) {
        this.cases = cases;
        this.audits = audits;
        this.accounts = accounts;
    }

    private enum TargetType { CAR, EVENT }

    @Transactional
    public ModerationOpened appeal(long eventId, ModerationSubmit input, String auth) {
        var actor = accounts.requireGameId(auth);
        String status = cases.selectEventStatus(eventId);
        if (status == null) throw Problems.of(HttpStatus.NOT_FOUND, "赛事不存在");
        if (!APPEALABLE_EVENT_STATUS.contains(status))
            throw Problems.of(HttpStatus.CONFLICT, "赛事开始录分后可提交成绩异议");
        if (!cases.isEventParticipant(eventId, actor.id()))
            throw Problems.of(HttpStatus.FORBIDDEN, "仅本场参赛者可提交成绩异议");
        return submit(actor.id(), eventId, TargetType.EVENT, "result_appeal", input.description());
    }

    @Transactional
    public ModerationOpened reportCar(long carId, ModerationSubmit input, String auth) {
        long actor = accounts.requirePlayer(auth).id();
        if (cases.selectCarId(carId) == null) throw Problems.of(HttpStatus.NOT_FOUND, "车队不存在");
        return submit(actor, carId, TargetType.CAR, "content_report", input.description());
    }

    public List<ModerationCaseView> mine(String auth) {
        long actor = accounts.requirePlayer(auth).id();
        return toViews(cases.selectMine(actor));
    }

    public List<ModerationCaseView> queue(String auth, String status, String kind) {
        accounts.requireAdministrator(auth);
        if (!QUEUE_STATUS_FILTER.contains(status) || !QUEUE_KIND_FILTER.contains(kind))
            throw Problems.of(HttpStatus.BAD_REQUEST, "筛选条件无效");
        return toViews(cases.selectQueue(status, kind));
    }

    @Transactional
    public void transition(long id, ModerationTransition input, String auth) {
        long admin = accounts.requireAdministrator(auth).id();
        ModerationCase current = cases.selectForUpdate(id);
        if (current == null) throw Problems.of(HttpStatus.NOT_FOUND, "工单不存在");
        String next = input.status();
        String resolution = input.resolution() == null ? null : input.resolution().strip();
        boolean terminal = TERMINAL_STATUS.contains(next);
        if (terminal && (resolution == null || resolution.isBlank()))
            throw Problems.of(HttpStatus.BAD_REQUEST, "请填写处理结论");
        // 目标状态与结论都没变就当幂等成功，不写审计。
        if (current.getStatus().equals(next) && (!terminal || Objects.equals(current.getResolution(), resolution)))
            return;
        if (TERMINAL_STATUS.contains(current.getStatus()))
            throw Problems.of(HttpStatus.CONFLICT, "该记录已结案");
        if (terminal) cases.closeCase(id, next, admin, resolution);
        else cases.updateStatus(id, next);
        audits.insertStatusChange(admin, "moderation.case_updated", "moderation_case", Long.toString(id),
            terminal ? resolution : null, current.getStatus(), next);
    }

    private ModerationOpened submit(long actor, long target, TargetType type, String kind, String description) {
        cases.lockReporter(actor);
        var duplicate = new LambdaQueryWrapper<ModerationCase>()
            .eq(ModerationCase::getReporterId, actor)
            .eq(type == TargetType.EVENT ? ModerationCase::getEventId : ModerationCase::getCarId, target)
            .eq(ModerationCase::getKind, kind)
            .in(ModerationCase::getStatus, OPEN_STATUS);
        if (cases.selectCount(duplicate) > 0)
            throw Problems.of(HttpStatus.CONFLICT, "已有未结案记录，可在我的反馈中查看");
        var entity = new ModerationCase();
        entity.setReporterId(actor);
        if (type == TargetType.EVENT) entity.setEventId(target);
        else entity.setCarId(target);
        entity.setKind(kind);
        entity.setDescription(description.strip());
        cases.insert(entity);
        return new ModerationOpened(Long.toString(entity.getId()));
    }

    private static List<ModerationCaseView> toViews(List<ModerationCaseRow> rows) {
        return rows.stream().map(row -> new ModerationCaseView(
            row.id(), row.kind(), row.status(), row.targetType(), row.targetId(), row.targetTitle(),
            row.reporter(), row.description(), row.resolution(),
            row.createdAt() == null ? null : row.createdAt().toInstant(ZoneOffset.UTC),
            row.resolvedAt() == null ? null : row.resolvedAt().toInstant(ZoneOffset.UTC))).toList();
    }
}
