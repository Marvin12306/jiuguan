package cn.jiuguan.common;

import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

/**
 * 玩家仍在其他进行中的车队里。
 *
 * <p>单独一个类型是因为响应体要多带一个 carId，前端要拿它跳到那辆车上。
 */
public class RecruitingCarConflict extends ResponseStatusException {
    private final String carId;

    public RecruitingCarConflict(long carId) {
        super(HttpStatus.CONFLICT, "你仍在其他车队，请先下车或结束原车队");
        this.carId = Long.toString(carId);
    }

    public String carId() {
        return carId;
    }
}
