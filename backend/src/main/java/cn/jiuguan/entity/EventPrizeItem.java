package cn.jiuguan.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;

/**
 * 奖励方案项。cash_final_rank 是生成列（现金项的 final_rank），用来保证
 * 「每个名次最多一笔现金」，不映射成字段。
 */
@TableName("event_prize_items")
public class EventPrizeItem {
    @TableId(type = IdType.AUTO)
    private Long id;
    private Long eventId;
    private Integer finalRank;
    private String kind;
    private Long amountFen;
    private String goodsName;
    private Integer quantity;
    private String sponsorLabel;

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }
    public Long getEventId() { return eventId; }
    public void setEventId(Long eventId) { this.eventId = eventId; }
    public Integer getFinalRank() { return finalRank; }
    public void setFinalRank(Integer finalRank) { this.finalRank = finalRank; }
    public String getKind() { return kind; }
    public void setKind(String kind) { this.kind = kind; }
    public Long getAmountFen() { return amountFen; }
    public void setAmountFen(Long amountFen) { this.amountFen = amountFen; }
    public String getGoodsName() { return goodsName; }
    public void setGoodsName(String goodsName) { this.goodsName = goodsName; }
    public Integer getQuantity() { return quantity; }
    public void setQuantity(Integer quantity) { this.quantity = quantity; }
    public String getSponsorLabel() { return sponsorLabel; }
    public void setSponsorLabel(String sponsorLabel) { this.sponsorLabel = sponsorLabel; }
}
