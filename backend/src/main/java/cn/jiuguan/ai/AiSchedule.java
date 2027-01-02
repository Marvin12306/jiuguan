package cn.jiuguan.ai;

import java.util.concurrent.atomic.AtomicBoolean;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

@Component
@ConditionalOnProperty(name="jiuguan.surface", havingValue="player", matchIfMissing=true)
class AiSchedule {
    private static final Logger log=LoggerFactory.getLogger(AiSchedule.class);
    private final AtomicBoolean running=new AtomicBoolean();
    private final AiLedger ledger;
    private final AiService service;

    AiSchedule(AiLedger ledger,AiService service) {
        this.ledger=ledger;
        this.service=service;
    }

    @Scheduled(fixedDelay=120000)
    void recover() {
        ledger.recover();
    }

    // 09:00 后可在当天补跑。使用单独线程，避免模型超时阻塞发车和分桌定时任务。
    @Scheduled(cron="${jiuguan.ai.daily-cron:0 */5 9-23 * * *}",zone="Asia/Shanghai")
    void report() {
        if(!running.compareAndSet(false,true)) return;
        Thread.startVirtualThread(()->{
            try {
                var today=ledger.today();
                if(ledger.due(today)) service.daily(today.minusDays(1));
            } catch(ResponseStatusException e) {
                if(e.getStatusCode().value()!=409) log.warn("日报未完成，状态码 {}",e.getStatusCode().value());
            } catch(Exception e) {
                log.warn("日报任务异常，异常类型 {}",e.getClass().getSimpleName());
            } finally {
                running.set(false);
            }
        });
    }
}
