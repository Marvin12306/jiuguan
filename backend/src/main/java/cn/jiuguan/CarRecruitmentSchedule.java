package cn.jiuguan;

import cn.jiuguan.service.CarService;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

@Component
class CarRecruitmentSchedule {
    private final CarService cars;

    CarRecruitmentSchedule(CarService cars) {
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
    @Scheduled(fixedDelayString="${JIUGUAN_CAR_AUTO_CONFIRM_INTERVAL_MS:5000}")
    void confirmCompletedScorecards() {
        for (long id : cars.carsDueForAutoConfirmation()) {
            try {
                cars.autoConfirmAndDisband(id);
            } catch (RuntimeException error) {
                LoggerFactory.getLogger(CarRecruitmentSchedule.class).error("车队 {} 自动确认并解散失败", id, error);
            }
        }
    }
}
