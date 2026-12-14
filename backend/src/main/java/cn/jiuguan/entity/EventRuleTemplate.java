package cn.jiuguan.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;

/** 赛制模板。owner_id 为空表示平台内置模板。 */
@TableName("event_rule_templates")
public class EventRuleTemplate {
    @TableId(type = IdType.AUTO)
    private Integer id;
    private String code;
    private Integer version;
    private String title;
    private Integer regularGames;
    private Integer advancePerTable;
    private String finalKind;
    private Integer finalGames;
    private Integer finalThreshold;
    private Boolean singleTable;
    private String sourceUrl;
    private Long ownerId;
    private Integer checkThreshold;
    private String teamMode;
    private Integer teamSize;
    private Boolean teammatesTogether;
    private Boolean advanceByTeamScore;

    private Integer rotationEvery;
    public Integer getRotationEvery() { return rotationEvery; }
    public void setRotationEvery(Integer value) { this.rotationEvery = value; }
    private Integer suggestedCapacity;
    public Integer getSuggestedCapacity() { return suggestedCapacity; }
    public void setSuggestedCapacity(Integer value) { this.suggestedCapacity = value; }
    private String advanceTotals;
    public String getAdvanceTotals() { return advanceTotals; }
    public void setAdvanceTotals(String value) { this.advanceTotals = value; }

    public Integer getId() { return id; }
    public void setId(Integer id) { this.id = id; }
    public String getCode() { return code; }
    public void setCode(String code) { this.code = code; }
    public Integer getVersion() { return version; }
    public void setVersion(Integer version) { this.version = version; }
    public String getTitle() { return title; }
    public void setTitle(String title) { this.title = title; }
    public Integer getRegularGames() { return regularGames; }
    public void setRegularGames(Integer regularGames) { this.regularGames = regularGames; }
    public Integer getAdvancePerTable() { return advancePerTable; }
    public void setAdvancePerTable(Integer advancePerTable) { this.advancePerTable = advancePerTable; }
    public String getFinalKind() { return finalKind; }
    public void setFinalKind(String finalKind) { this.finalKind = finalKind; }
    public Integer getFinalGames() { return finalGames; }
    public void setFinalGames(Integer finalGames) { this.finalGames = finalGames; }
    public Integer getFinalThreshold() { return finalThreshold; }
    public void setFinalThreshold(Integer finalThreshold) { this.finalThreshold = finalThreshold; }
    public Boolean getSingleTable() { return singleTable; }
    public void setSingleTable(Boolean singleTable) { this.singleTable = singleTable; }
    public String getSourceUrl() { return sourceUrl; }
    public void setSourceUrl(String sourceUrl) { this.sourceUrl = sourceUrl; }
    public Long getOwnerId() { return ownerId; }
    public void setOwnerId(Long ownerId) { this.ownerId = ownerId; }
    public Integer getCheckThreshold() { return checkThreshold; }
    public void setCheckThreshold(Integer checkThreshold) { this.checkThreshold = checkThreshold; }
    public String getTeamMode() { return teamMode; }
    public void setTeamMode(String teamMode) { this.teamMode = teamMode; }
    public Integer getTeamSize() { return teamSize; }
    public void setTeamSize(Integer teamSize) { this.teamSize = teamSize; }
    public Boolean getTeammatesTogether() { return teammatesTogether; }
    public void setTeammatesTogether(Boolean teammatesTogether) { this.teammatesTogether = teammatesTogether; }
    public Boolean getAdvanceByTeamScore() { return advanceByTeamScore; }
    public void setAdvanceByTeamScore(Boolean advanceByTeamScore) { this.advanceByTeamScore = advanceByTeamScore; }
}
