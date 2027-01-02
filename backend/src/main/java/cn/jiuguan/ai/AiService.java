package cn.jiuguan.ai;

import static cn.jiuguan.common.Problems.of;
import static org.springframework.http.HttpStatus.*;

import java.time.*;
import java.util.*;
import java.util.concurrent.TimeUnit;
import org.springframework.stereotype.Service;

@Service
public class AiService {
    public record Request(String feature, Long eventId, String season, LocalDate day, String topic, Boolean cacheOnly,
                          String expectedMode) {}
    public record Draft(String feature, String title, String text, List<AiFacts.Fact> facts, Instant generatedAt,
                         boolean cached, int remaining, String mode, String model) {}

    private final AiFacts facts;
    private final AiLedger ledger;
    private final AiModel model;

    AiService(AiFacts facts, AiLedger ledger, AiModel model) {
        this.facts=facts;
        this.ledger=ledger;
        this.model=model;
    }

    Draft manual(long actor,boolean admin,Request request) {
        if(request==null || request.feature()==null) throw of(BAD_REQUEST,"请选择功能");
        switch(request.feature()) {
            case "assistant","report" -> {
                if(request.eventId()==null || request.eventId()<1) throw of(BAD_REQUEST,"请选择赛事");
                if(request.topic()!=null && (!request.feature().equals("assistant") ||
                    !Set.of("progress","advance","remind","reserve").contains(request.topic())))
                    throw of(BAD_REQUEST,"请选择赛事助手的预设问题");
            }
            case "analysis" -> {
                if(request.season()!=null && !request.season().matches("current|[1-9][0-9]{0,18}"))
                    throw of(BAD_REQUEST,"请选择赛季");
            }
            case "daily" -> {
                if(!admin) throw of(FORBIDDEN,"酒馆日报由管理后台生成");
                if(request.day()==null || !request.day().isBefore(ledger.today()) || request.day().getYear()<1970)
                    throw of(BAD_REQUEST,"请选择北京时间昨天或更早的日期");
            }
            default -> throw of(BAD_REQUEST,"请选择有效功能");
        }
        return generate(actor,request);
    }

    void daily(LocalDate day) {
        generate(null,new Request("daily",null,null,day,null,false,null));
    }

    private Draft generate(Long actor,Request request) {
        String feature=request.feature();
        String topic=feature.equals("assistant")?Objects.requireNonNullElse(request.topic(),"progress"):"";
        ledger.checkEnabled(feature);
        if(request.expectedMode()!=null && !request.expectedMode().equals(model.mode()))
            throw of(CONFLICT,"生成方式已变更，请刷新后重新确认");
        // 每次请求先查当前权限和权威记录，再命中缓存。客户端不能提供成绩、玩家 ID 或对话内容。
        var data=facts.build(feature,actor==null?0:actor,Objects.requireNonNullElse(request.eventId(),0L),
            request.season(),request.day(),topic);
        var plan=model.plan(feature,topic,data);
        var ticket=ledger.reserve(actor,feature,plan.fingerprint(),plan.hold(),request.day(),
            Boolean.TRUE.equals(request.cacheOnly()));
        if(ticket.cached()!=null)
            return new Draft(feature,data.title(),ticket.cached(),data.facts(),ticket.at(),true,
                ticket.remaining(),model.mode(),model.name());
        long start=System.nanoTime();
        var outcome=model.generate(plan);
        int elapsed=(int)TimeUnit.NANOSECONDS.toMillis(System.nanoTime()-start);
        Instant stamp=ledger.finish(ticket,outcome,elapsed);
        if(outcome.text()==null) throw of(BAD_GATEWAY,outcome.message());
        return new Draft(feature,data.title(),outcome.text(),data.facts(),stamp,false,
            ledger.status(actor==null?0:actor).remaining(),model.mode(),model.name());
    }
}
