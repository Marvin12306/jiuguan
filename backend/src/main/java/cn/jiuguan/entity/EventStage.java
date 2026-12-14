package cn.jiuguan.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;

/** 赛事阶段。kind 为 qualifier 或 final。 */
@TableName("event_stages")
public class EventStage {
    @TableId(type = IdType.AUTO)
    private Long id;
    private Long eventId;
    private Long ruleVersionId;
    private Integer stageNo;
    private String kind;
    private String status;
    private Integer gameLimit;
    private Integer pointsThreshold;

    private Integer advanceTotal;
    public Integer getAdvanceTotal() { return advanceTotal; }
    public void setAdvanceTotal(Integer value) { this.advanceTotal = value; }

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }
    public Long getEventId() { return eventId; }
    public void setEventId(Long eventId) { this.eventId = eventId; }
    public Long getRuleVersionId() { return ruleVersionId; }
    public void setRuleVersionId(Long ruleVersionId) { this.ruleVersionId = ruleVersionId; }
    public Integer getStageNo() { return stageNo; }
    public void setStageNo(Integer stageNo) { this.stageNo = stageNo; }
    public String getKind() { return kind; }
    public void setKind(String kind) { this.kind = kind; }
    public String getStatus() { return status; }
    public void setStatus(String status) { this.status = status; }
    public Integer getGameLimit() { return gameLimit; }
    public void setGameLimit(Integer gameLimit) { this.gameLimit = gameLimit; }
    public Integer getPointsThreshold() { return pointsThreshold; }
    public void setPointsThreshold(Integer pointsThreshold) { this.pointsThreshold = pointsThreshold; }
}
