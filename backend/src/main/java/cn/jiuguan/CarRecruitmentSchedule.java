package cn.jiuguan;

import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

@Component
class CarRecruitmentSchedule {
    private final Cars cars;

    CarRecruitmentSchedule(Cars cars) {
        this.cars = cars;
    }

    @Scheduled(fixedDelayString="${JIUGUAN_CAR_RECRUITMENT_INTERVAL_MS:30000}")
    void scan() {
        for (long id : cars.idleRecruitingCars()) {
            try {
                cars.disbandIdleRecruitment(id);
            } catch (RuntimeException error) {
                LoggerFactory.getLogger(CarRecruitmentSchedule.class).error("车队 {} 自动解散失败", id, error);
            }
        }
    }
}
