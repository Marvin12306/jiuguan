package cn.jiuguan.service;

import cn.jiuguan.EventScoreSocket;
import cn.jiuguan.common.Problems;
import cn.jiuguan.common.DrawEntry;
import cn.jiuguan.dto.EventSeating;
import cn.jiuguan.mapper.AuditEventMapper;
import cn.jiuguan.mapper.EventMapper;
import cn.jiuguan.mapper.EventSeatingMapper;
import cn.jiuguan.mapper.EventStageMapper;
import cn.jiuguan.mapper.EventTableSeatMapper;
import cn.jiuguan.mapper.model.EventStageRow;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Objects;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class EventSeatingService {
    private final EventMapper events;
    private final EventStageMapper stages;
    private final EventSeatingMapper seating;
    private final EventTableSeatMapper seats;
    private final AccountService accounts;
    private final AuditEventMapper audits;
    private final EventScoreSocket socket;

    public EventSeatingService(EventMapper events, EventStageMapper stages, EventSeatingMapper seating,
                               EventTableSeatMapper seats, AccountService accounts,
                               AuditEventMapper audits, EventScoreSocket socket) {
        this.events = events;
        this.stages = stages;
        this.seating = seating;
        this.seats = seats;
        this.accounts = accounts;
        this.audits = audits;
        this.socket = socket;
    }

    public void configure(long event, String mode, Integer limit) {
        seating.insert(event, mode, limit);
    }

    public EventSeating view(long event, Long actor) {
        var settings = seating.settings(event);
        if (settings == null) return null;
        var stage = stages.selectCurrent(event);
        int number = stage == null ? 0 : stage.number();
        if (stage == null || !settings.mode().equals("free"))
            return new EventSeating(settings.mode(), settings.firstRoundTeamLimit(), number, false, false, null, List.of());
        Long draw = seating.publishedDraw(stage.id());
        if (draw == null)
            return new EventSeating(settings.mode(), settings.firstRoundTeamLimit(), number, false, false, null, List.of());
        var state = events.selectState(event, false);
        var active = seating.seats(draw);
        var drawTables = seating.tables(draw);
        var tables = drawTables.stream().map(table -> new EventSeating.Table(table.number(), table.capacity(),
            (int) active.stream().filter(seat -> seat.tableId() == table.id()).count())).toList();
        boolean open = eligibleEvent(state.state(), stage) && !seating.reportingStarted(draw);
        Long mine = actor == null ? null : seating.registration(draw, actor);
        Integer myTable = active.stream().filter(seat -> Objects.equals(seat.registration(), mine))
            .findFirst().flatMap(seat -> drawTables.stream().filter(table -> table.id() == seat.tableId()).findFirst())
            .map(EventSeatingMapper.Table::number).orElse(null);
        return new EventSeating(settings.mode(), settings.firstRoundTeamLimit(), number, open && mine != null,
            open && tables.stream().anyMatch(table -> table.occupied() < table.capacity())
                && accounts.canManageEvent(actor, state.organizer()), myTable, tables);
    }

    @Transactional
    public void choose(long event, int round, int number, String authorization) {
        assign(event, round, number, accounts.requireGameId(authorization).id());
    }

    @Transactional
    public void fill(long event, int round, long actor) {
        assign(event, round, null, actor);
    }

    private void assign(long event, int round, Integer number, long actor) {
        var state = events.selectState(event, true);
        if (state == null) throw Problems.of(HttpStatus.NOT_FOUND, "赛事不存在");
        if (number == null && !accounts.canManageEvent(actor, state.organizer()))
            throw Problems.of(HttpStatus.FORBIDDEN, "仅主办方或协办管理员可补齐座位");
        var settings = seating.settings(event);
        var stage = stages.selectCurrent(event);
        if (settings == null || !settings.mode().equals("free") || stage == null
                || stage.number() != round || !eligibleEvent(state.state(), stage))
            throw conflict("当前轮次未开放自由选桌");
        Long draw = seating.publishedDraw(stage.id());
        if (draw == null || seating.reportingStarted(draw)) throw conflict("当前轮次座位已锁定");

        var tables = seating.tables(draw);
        var tableIndices = new HashMap<Long, Integer>();
        for (int i = 0; i < tables.size(); i++) tableIndices.put(tables.get(i).id(), i);
        var occupied = seating.seats(draw);
        var fixed = new HashMap<Long, Integer>();
        for (var seat : occupied) fixed.put(seat.registration(), tableIndices.get(seat.tableId()));
        var entries = new ArrayList<>(seating.entries(draw).stream()
            .map(row -> new DrawEntry(row.registration(), row.gameId(), row.teamId())).toList());
        var sizes = tables.stream().map(EventSeatingMapper.Table::capacity).toList();
        int limit = round == 1 && settings.firstRoundTeamLimit() != null ? settings.firstRoundTeamLimit() : 8;
        if (number != null) {
            Long registration = seating.registration(draw, actor);
            if (registration == null) throw Problems.of(HttpStatus.FORBIDDEN, "仅本轮参赛选手可选桌");
            if (number < 1 || number > tables.size()) throw conflict("桌号无效");
            int index = number - 1;
            Integer previous = fixed.put(registration, index);
            if (Objects.equals(previous, index)) return;
            if (EventSeatAllocation.allocate(entries, sizes, fixed, limit).isEmpty())
                throw conflict("该桌已满、达到同队上限，或选桌后其他选手无法入座");
            if (previous != null) occupied.stream().filter(seat -> seat.registration() == registration)
                .findFirst().ifPresent(seat -> {
                    if (seats.vacate(seat.id()) != 1)
                        throw conflict("座位已变更或入座时间异常，请刷新后重试，仍失败请联系管理员");
                });
            assignSeat(draw, tables.get(index).id(), registration, occupied);
        } else {
            if (entries.size() == occupied.size()) return;
            Collections.shuffle(entries);
            var result = EventSeatAllocation.allocate(entries, sizes, fixed, limit)
                .orElseThrow(() -> conflict("无法补齐座位，请检查参赛名单"));
            for (int i = 0; i < tables.size(); i++) {
                long table = tables.get(i).id();
                var taken = takenAt(table, occupied);
                for (var entry : result.get(i)) {
                    if (!fixed.containsKey(entry.registration())) {
                        int seat = firstAvailable(taken);
                        seats.insertSeat(draw, table, seat, entry.registration());
                        taken[seat] = true;
                    }
                }
            }
        }
        audits.insertEventAction(actor, event, number == null ? "event.seats_filled" : "event.seat_chosen", Long.toString(draw));
        socket.changedAfterCommit("events", event);
    }

    private void assignSeat(long draw, long table, long registration, List<EventSeatingMapper.Seat> occupied) {
        seats.insertSeat(draw, table, firstAvailable(takenAt(table, occupied)), registration);
    }

    private static boolean[] takenAt(long table, List<EventSeatingMapper.Seat> seats) {
        var taken = new boolean[9];
        for (var seat : seats) if (seat.tableId() == table) taken[seat.number()] = true;
        return taken;
    }

    private static int firstAvailable(boolean[] taken) {
        int seat = 1;
        while (taken[seat]) seat++;
        return seat;
    }

    private static boolean eligibleEvent(String status, EventStageRow stage) {
        return (status.equals("drawn") || status.equals("running")) && stage.status().equals("drawn");
    }

    private static org.springframework.web.server.ResponseStatusException conflict(String message) {
        return Problems.of(HttpStatus.CONFLICT, message);
    }
}
