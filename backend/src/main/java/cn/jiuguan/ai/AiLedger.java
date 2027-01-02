package cn.jiuguan.ai;

import static cn.jiuguan.common.Problems.of;
import static org.springframework.http.HttpStatus.*;

import java.math.BigDecimal;
import java.sql.*;
import java.time.*;
import java.util.List;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/** 两个端口共用同一账本。只在预占、结算和修改配置时持有单行锁，锁外调用模型。 */
@Service
public class AiLedger {
    private final JdbcTemplate db;
    private final AiModel model;

    AiLedger(JdbcTemplate db, AiModel model) {
        this.db=db;
        this.model=model;
    }

    public record Change(Boolean enabled, Boolean assistant, Boolean report, Boolean analysis, Boolean daily,
                         Boolean autoDaily, Integer dailyLimit, BigDecimal monthlyBudget, Long revision) {}
    public record Settings(boolean enabled, boolean assistant, boolean report, boolean analysis, boolean daily,
                           boolean autoDaily, int dailyLimit, BigDecimal monthlyBudget, BigDecimal spent,
                           BigDecimal reserved, String mode, String model, String provider, boolean keyConfigured,
                           long revision) {}
    public record Status(boolean enabled, boolean assistant, boolean report, boolean analysis, boolean daily,
                         int dailyLimit, int remaining, String mode, String model) {}
    public record Entry(String id, String feature, String actorId, String status, String mode, String model,
                        int inputTokens, int outputTokens, BigDecimal cost, int latencyMs, String message,
                        Instant createdAt) {}
    record Ticket(long id, String fingerprint, BigDecimal hold, String cached, Instant at, int remaining) {}
    private record Usage(BigDecimal spent, BigDecimal reserved) {}

    private Change config(boolean lock) {
        return db.queryForObject("SELECT * FROM ai_settings WHERE id=1"+(lock?" FOR UPDATE":""),
            (r,n)->new Change(r.getBoolean("enabled"),r.getBoolean("assistant"),r.getBoolean("report"),
                r.getBoolean("analysis"),r.getBoolean("daily"),r.getBoolean("auto_daily"),
                r.getInt("daily_limit"),r.getBigDecimal("monthly_budget"),r.getLong("revision")));
    }

    LocalDate today() {
        return db.queryForObject("SELECT DATE(UTC_TIMESTAMP() + INTERVAL 8 HOUR)",LocalDate.class);
    }

    private Usage usage(LocalDate day) {
        LocalDate start=day.withDayOfMonth(1);
        return db.queryForObject("""
            SELECT COALESCE(SUM(cost),0),COALESCE(SUM(CASE WHEN status='pending' THEN reserved ELSE 0 END),0)
            FROM ai_calls WHERE billing_day>=? AND billing_day<?
            """,(r,n)->new Usage(r.getBigDecimal(1),r.getBigDecimal(2)),start,start.plusMonths(1));
    }

    private int left(Change c, Long actor, LocalDate day) {
        if(actor==null) return 0;
        int used=db.queryForObject("""
            SELECT COUNT(*) FROM ai_calls WHERE actor_id=? AND billing_day=?
                AND (status IN ('success','pending','uncertain') OR cost>0)
            """,Integer.class,actor,day);
        return Math.max(0,c.dailyLimit()-used);
    }

    Status status(long actor) {
        var c=config(false);
        return new Status(c.enabled(),c.assistant(),c.report(),c.analysis(),c.daily(),c.dailyLimit(),
            left(c,actor,today()),model.mode(),model.name());
    }

    Settings settings() {
        var c=config(false);
        var u=usage(today());
        return new Settings(c.enabled(),c.assistant(),c.report(),c.analysis(),c.daily(),c.autoDaily(),
            c.dailyLimit(),c.monthlyBudget(),u.spent(),u.reserved(),model.mode(),model.name(),model.provider(),
            model.keyConfigured(),c.revision());
    }

    @Transactional
    public Settings update(long actor, Change c) {
        if(c.enabled()==null || c.assistant()==null || c.report()==null || c.analysis()==null ||
           c.daily()==null || c.autoDaily()==null || c.autoDaily() && !c.daily() || c.dailyLimit()==null || c.dailyLimit()<1 ||
           c.dailyLimit()>100 || c.monthlyBudget()==null || c.monthlyBudget().compareTo(new BigDecimal("0.01"))<0 ||
           c.monthlyBudget().compareTo(BigDecimal.valueOf(10000))>0 || c.monthlyBudget().stripTrailingZeros().scale()>2)
            throw of(BAD_REQUEST,"请核对所有开关、每日次数（1–100）和每月预算（0.01–10000 元，最多两位小数）");
        var old=config(true);
        if(!old.revision().equals(c.revision())) throw of(CONFLICT,"设置已被其他管理员修改，请重新加载");
        db.update("""
            UPDATE ai_settings SET enabled=?, assistant=?, report=?, analysis=?, daily=?, auto_daily=?,
                daily_limit=?, monthly_budget=?, revision=revision+1 WHERE id=1
            """,c.enabled(),c.assistant(),c.report(),c.analysis(),c.daily(),c.autoDaily(),c.dailyLimit(),c.monthlyBudget());
        db.update("""
            INSERT INTO audit_events(actor_id,action,object_type,object_key,reason)
            VALUES(?,'ai.settings','ai','1',?)
            """,actor,"AI 配置更新："+summary(old)+" → "+summary(c));
        return settings();
    }

    private String summary(Change c) {
        return (c.enabled()?"开启":"关闭")+"，每天 "+c.dailyLimit()+" 次，每月 "+c.monthlyBudget().toPlainString()+
            " 元，助手"+state(c.assistant())+"、战报"+state(c.report())+"、分析"+state(c.analysis())+
            "、日报"+state(c.daily())+"、定时"+state(c.autoDaily());
    }

    private String state(boolean enabled) {
        return enabled?"开":"关";
    }

    List<Entry> logs(int limit) {
        return db.query("""
            SELECT id,feature,actor_id,status,mode,model,input_tokens,output_tokens,cost,latency_ms,message,created_at
              FROM ai_calls ORDER BY id DESC LIMIT ?
            """,(r,n)->new Entry(r.getString("id"),r.getString("feature"),r.getString("actor_id"),
                r.getString("status"),r.getString("mode"),r.getString("model"),r.getInt("input_tokens"),
                r.getInt("output_tokens"),r.getBigDecimal("cost"),r.getInt("latency_ms"),r.getString("message"),
                instant(r,"created_at")),Math.min(100,Math.max(limit,1)));
    }

    private static Instant instant(ResultSet r,String name) throws SQLException {
        return r.getObject(name,LocalDateTime.class).toInstant(ZoneOffset.UTC);
    }

    private boolean allowed(Change c,String feature) {
        return c.enabled() && switch(feature) {
            case "daily" -> c.daily();
            case "assistant" -> c.assistant();
            case "report" -> c.report();
            case "analysis" -> c.analysis();
            default -> false;
        };
    }

    void checkEnabled(String feature) {
        if(!allowed(config(false),feature)) throw of(SERVICE_UNAVAILABLE,"这项功能已停用");
        if(model.mode().equals("unavailable")) throw of(SERVICE_UNAVAILABLE,"模型服务未配置完整，请联系管理员");
    }

    private long insert(Long actor,String feature,LocalDate day,String key,String status,BigDecimal hold,String note) {
        var keys=new GeneratedKeyHolder();
        db.update(con->{
            var ps=con.prepareStatement("""
              INSERT INTO ai_calls(actor_id,feature,billing_day,fingerprint,mode,model,status,reserved,message)
              VALUES(?,?,?,?,?,?,?,?,?)
              """,Statement.RETURN_GENERATED_KEYS);
            ps.setObject(1,actor); ps.setString(2,feature); ps.setObject(3,day); ps.setString(4,key);
            ps.setString(5,model.mode()); ps.setString(6,model.name()); ps.setString(7,status);
            ps.setBigDecimal(8,hold); ps.setString(9,note);
            return ps;
        },keys);
        return keys.getKey().longValue();
    }

    private boolean ranToday(LocalDate day) {
        return db.queryForObject("SELECT EXISTS(SELECT 1 FROM ai_calls WHERE actor_id IS NULL AND billing_day=?)",
            Boolean.class,day);
    }

    boolean due(LocalDate day) {
        var c=config(false);
        return c.enabled() && c.daily() && c.autoDaily() && !model.mode().equals("unavailable") && !ranToday(day);
    }

    @Transactional(noRollbackFor=ResponseStatusException.class)
    public Ticket reserve(Long actor,String feature,String key,BigDecimal hold,LocalDate reportDay,boolean cacheOnly) {
        var c=config(true);
        var day=today();
        if(!allowed(c,feature)) throw of(SERVICE_UNAVAILABLE,"这项功能已停用");
        if(actor==null && (!c.autoDaily() || !day.minusDays(1).equals(reportDay) || ranToday(day)))
            throw of(CONFLICT,"已生成日报或定时任务已关闭");
        expire();
        int remaining=left(c,actor,day);
        var cached=db.query("""
            SELECT o.content,c.finished_at FROM ai_outputs o JOIN ai_calls c ON c.id=o.call_id
              WHERE o.fingerprint=?
            """,(r,n)->new Ticket(0,key,BigDecimal.ZERO,r.getString(1),instant(r,"finished_at"),remaining),key);
        if(!cached.isEmpty()) {
            insert(actor,feature,day,key,"cached",BigDecimal.ZERO,"复用已有结果，不扣次数");
            return cached.getFirst();
        }
        if(db.queryForObject("SELECT EXISTS(SELECT 1 FROM ai_calls WHERE fingerprint=? AND status='pending')",Boolean.class,key))
            throw of(CONFLICT,"相同内容正在生成，请稍后查看");
        if(cacheOnly) throw of(CONFLICT,"当前数据暂无可复用的内容，有剩余额度时可生成新稿");
        if(actor!=null && remaining==0) {
            insert(actor,feature,day,key,"denied",BigDecimal.ZERO,"当日次数已用完");
            throw of(TOO_MANY_REQUESTS,"今日生成次数已用完，已有结果仍可查看");
        }
        if(hold.signum()>0) {
            var u=usage(day);
            if(u.spent().add(u.reserved()).add(hold).compareTo(c.monthlyBudget())>0) {
                insert(actor,feature,day,key,"denied",BigDecimal.ZERO,"月预算不足");
                throw of(TOO_MANY_REQUESTS,"本月剩余预算不足以覆盖本次生成");
            }
        }
        long id=insert(actor,feature,day,key,"pending",hold,"生成中");
        return new Ticket(id,key,hold,null,Instant.now(),Math.max(0,remaining-1));
    }

    // 应用重启或进程异常后，不能把可能已经计费的云端请求当作零费用重试。
    private void expire() {
        db.update("""
            UPDATE ai_calls SET status=IF(mode='cloud','uncertain','failed'), cost=reserved,
              finished_at=UTC_TIMESTAMP(6),message=IF(mode='cloud','请求中断，按预占金额保守记账','本地生成中断')
              WHERE status='pending' AND created_at<UTC_TIMESTAMP(6)-INTERVAL 2 MINUTE
            """);
    }

    @Transactional
    public void recover() {
        config(true);
        expire();
    }

    @Transactional
    public Instant finish(Ticket ticket,AiModel.Outcome result,int elapsed) {
        config(true);
        int changed=db.update("""
            UPDATE ai_calls SET status=?, input_tokens=?, output_tokens=?, cost=?, latency_ms=?, message=?,
              finished_at=UTC_TIMESTAMP(6) WHERE id=? AND status='pending'
            """,result.status(),result.input(),result.output(),result.cost(),elapsed,result.message(),ticket.id());
        if(changed!=1) throw of(CONFLICT,"生成任务已失效，请刷新后查看");
        if(result.text()!=null)
            db.update("INSERT INTO ai_outputs(fingerprint,call_id,content) VALUES(?,?,?)",
                ticket.fingerprint(),ticket.id(),result.text());
        return db.queryForObject("SELECT finished_at FROM ai_calls WHERE id=?",
            (r,n)->instant(r,"finished_at"),ticket.id());
    }
}
