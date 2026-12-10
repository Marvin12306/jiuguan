package cn.jiuguan.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import java.time.LocalDateTime;

/**
 * 赛事赞助登记。initial_event_id 是「每场赛事只能有一笔初始赞助」的生成列，
 * 只在唯一索引里用，不映射成字段。
 */
@TableName("event_sponsorships")
public class EventSponsorship {
    @TableId(type = IdType.AUTO)
    private Long id;
    private Long eventId;
    private String kind;
    private Long submittedBy;
    private String sponsorLabel;
    private Boolean publicAnonymous;
    private Long amountFen;
    private String status;
    private String requestKey;
    private String note;
    private Long receiptFileId;
    private LocalDateTime createdAt;
    private Long confirmedBy;
    private LocalDateTime confirmedAt;
    private Long refundedBy;
    private LocalDateTime refundedAt;

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }
    public Long getEventId() { return eventId; }
    public void setEventId(Long eventId) { this.eventId = eventId; }
    public String getKind() { return kind; }
    public void setKind(String kind) { this.kind = kind; }
    public Long getSubmittedBy() { return submittedBy; }
    public void setSubmittedBy(Long submittedBy) { this.submittedBy = submittedBy; }
    public String getSponsorLabel() { return sponsorLabel; }
    public void setSponsorLabel(String sponsorLabel) { this.sponsorLabel = sponsorLabel; }
    public Boolean getPublicAnonymous() { return publicAnonymous; }
    public void setPublicAnonymous(Boolean publicAnonymous) { this.publicAnonymous = publicAnonymous; }
    public Long getAmountFen() { return amountFen; }
    public void setAmountFen(Long amountFen) { this.amountFen = amountFen; }
    public String getStatus() { return status; }
    public void setStatus(String status) { this.status = status; }
    public String getRequestKey() { return requestKey; }
    public void setRequestKey(String requestKey) { this.requestKey = requestKey; }
    public String getNote() { return note; }
    public void setNote(String note) { this.note = note; }
    public Long getReceiptFileId() { return receiptFileId; }
    public void setReceiptFileId(Long receiptFileId) { this.receiptFileId = receiptFileId; }
    public LocalDateTime getCreatedAt() { return createdAt; }
    public void setCreatedAt(LocalDateTime createdAt) { this.createdAt = createdAt; }
    public Long getConfirmedBy() { return confirmedBy; }
    public void setConfirmedBy(Long confirmedBy) { this.confirmedBy = confirmedBy; }
    public LocalDateTime getConfirmedAt() { return confirmedAt; }
    public void setConfirmedAt(LocalDateTime confirmedAt) { this.confirmedAt = confirmedAt; }
    public Long getRefundedBy() { return refundedBy; }
    public void setRefundedBy(Long refundedBy) { this.refundedBy = refundedBy; }
    public LocalDateTime getRefundedAt() { return refundedAt; }
    public void setRefundedAt(LocalDateTime refundedAt) { this.refundedAt = refundedAt; }
}
