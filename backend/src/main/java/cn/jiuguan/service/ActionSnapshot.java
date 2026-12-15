package cn.jiuguan.service;

import cn.jiuguan.dto.CarScoreView;
import cn.jiuguan.mapper.model.EventRawSeatRow;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.UUID;

/** 操作前展示的数据摘要。只使用稳定标识和状态，忽略姓名、排序和装饰变化。 */
final class ActionSnapshot {
    private ActionSnapshot() {}

    static String digest(String value) {
        return UUID.nameUUIDFromBytes(value.getBytes(StandardCharsets.UTF_8)).toString();
    }

    static String car(long round, String status, String roster, List<CarScoreView> scores) {
        return digest("car:" + round + ":" + status + ":" + roster + ":" + scores.stream()
            .map(s -> s.playerId() + ":" + s.rank() + ":" + s.version() + ":" + s.leaving())
            .sorted().toList());
    }

    static String desk(long desk, int number, List<EventRawSeatRow> seats) {
        return digest("desk:" + desk + ":" + number + ":" + seats.stream()
            .map(s -> s.seatId() + ":" + s.registration() + ":" + s.rank() + ":" + s.version())
            .sorted().toList());
    }
}
