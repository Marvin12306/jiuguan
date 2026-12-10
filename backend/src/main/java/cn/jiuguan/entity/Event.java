package cn.jiuguan.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import java.time.LocalDateTime;

/**
 * 赛事主记录。
 *
 * <p>team_size、teammates_together、signup_opens_at 可为空；
 * advance_by_team_score、instant_event 由后续迁移补上，带非空默认值。
 */
@TableName("events")
public class Event {
    @TableId(type = IdType.AUTO)
    private Long id;
    private Long organizerId;
    private String title;
    private Integer capacity;
    private LocalDateTime signupClosesAt;
    private LocalDateTime startsAt;
    private String status;
    private Long activeRuleVersionId;
    private LocalDateTime signupLockedAt;
    private LocalDateTime prizeLockedAt;
    private LocalDateTime createdAt;
    private LocalDateTime signupOpensAt;
    private String teamMode;
    private Integer teamSize;
    private Boolean teammatesTogether;
    private Boolean advanceByTeamScore;
    private Boolean instantEvent;

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }
    public Long getOrganizerId() { return organizerId; }
    public void setOrganizerId(Long organizerId) { this.organizerId = organizerId; }
    public String getTitle() { return title; }
    public void setTitle(String title) { this.title = title; }
    public Integer getCapacity() { return capacity; }
    public void setCapacity(Integer capacity) { this.capacity = capacity; }
    public LocalDateTime getSignupClosesAt() { return signupClosesAt; }
    public void setSignupClosesAt(LocalDateTime signupClosesAt) { this.signupClosesAt = signupClosesAt; }
    public LocalDateTime getStartsAt() { return startsAt; }
    public void setStartsAt(LocalDateTime startsAt) { this.startsAt = startsAt; }
    public String getStatus() { return status; }
    public void setStatus(String status) { this.status = status; }
    public Long getActiveRuleVersionId() { return activeRuleVersionId; }
    public void setActiveRuleVersionId(Long activeRuleVersionId) { this.activeRuleVersionId = activeRuleVersionId; }
    public LocalDateTime getSignupLockedAt() { return signupLockedAt; }
    public void setSignupLockedAt(LocalDateTime signupLockedAt) { this.signupLockedAt = signupLockedAt; }
    public LocalDateTime getPrizeLockedAt() { return prizeLockedAt; }
    public void setPrizeLockedAt(LocalDateTime prizeLockedAt) { this.prizeLockedAt = prizeLockedAt; }
    public LocalDateTime getCreatedAt() { return createdAt; }
    public void setCreatedAt(LocalDateTime createdAt) { this.createdAt = createdAt; }
    public LocalDateTime getSignupOpensAt() { return signupOpensAt; }
    public void setSignupOpensAt(LocalDateTime signupOpensAt) { this.signupOpensAt = signupOpensAt; }
    public String getTeamMode() { return teamMode; }
    public void setTeamMode(String teamMode) { this.teamMode = teamMode; }
    public Integer getTeamSize() { return teamSize; }
    public void setTeamSize(Integer teamSize) { this.teamSize = teamSize; }
    public Boolean getTeammatesTogether() { return teammatesTogether; }
    public void setTeammatesTogether(Boolean teammatesTogether) { this.teammatesTogether = teammatesTogether; }
    public Boolean getAdvanceByTeamScore() { return advanceByTeamScore; }
    public void setAdvanceByTeamScore(Boolean advanceByTeamScore) { this.advanceByTeamScore = advanceByTeamScore; }
    public Boolean getInstantEvent() { return instantEvent; }
    public void setInstantEvent(Boolean instantEvent) { this.instantEvent = instantEvent; }
}
