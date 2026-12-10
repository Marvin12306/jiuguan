package cn.jiuguan.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import java.time.LocalDateTime;

/** 车队主记录。starts_at 可为空（不设开打时间）。 */
@TableName("car_sessions")
public class CarSession {
    @TableId(type = IdType.AUTO)
    private Long id;
    private Long captainId;
    private String title;
    private String notes;
    private String voicePreference;
    private LocalDateTime startsAt;
    private Integer capacity;
    private String status;
    private LocalDateTime createdAt;
    private LocalDateTime closedAt;
    private LocalDateTime recruitmentActivityAt;

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }
    public Long getCaptainId() { return captainId; }
    public void setCaptainId(Long captainId) { this.captainId = captainId; }
    public String getTitle() { return title; }
    public void setTitle(String title) { this.title = title; }
    public String getNotes() { return notes; }
    public void setNotes(String notes) { this.notes = notes; }
    public String getVoicePreference() { return voicePreference; }
    public void setVoicePreference(String voicePreference) { this.voicePreference = voicePreference; }
    public LocalDateTime getStartsAt() { return startsAt; }
    public void setStartsAt(LocalDateTime startsAt) { this.startsAt = startsAt; }
    public Integer getCapacity() { return capacity; }
    public void setCapacity(Integer capacity) { this.capacity = capacity; }
    public String getStatus() { return status; }
    public void setStatus(String status) { this.status = status; }
    public LocalDateTime getCreatedAt() { return createdAt; }
    public void setCreatedAt(LocalDateTime createdAt) { this.createdAt = createdAt; }
    public LocalDateTime getClosedAt() { return closedAt; }
    public void setClosedAt(LocalDateTime closedAt) { this.closedAt = closedAt; }
    public LocalDateTime getRecruitmentActivityAt() { return recruitmentActivityAt; }
    public void setRecruitmentActivityAt(LocalDateTime recruitmentActivityAt) { this.recruitmentActivityAt = recruitmentActivityAt; }
}
