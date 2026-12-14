package cn.jiuguan.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;

/** 一张桌。advanceCount 为 0 表示无单桌配额，不打晋级。 */
@TableName("event_tables")
public class EventTableEntity {
    @TableId(type = IdType.AUTO)
    private Long id;
    private Long drawId;
    private Integer tableNo;
    private Integer expectedPlayers;
    private Integer advanceCount;

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }
    public Long getDrawId() { return drawId; }
    public void setDrawId(Long drawId) { this.drawId = drawId; }
    public Integer getTableNo() { return tableNo; }
    public void setTableNo(Integer tableNo) { this.tableNo = tableNo; }
    public Integer getExpectedPlayers() { return expectedPlayers; }
    public void setExpectedPlayers(Integer expectedPlayers) { this.expectedPlayers = expectedPlayers; }
    public Integer getAdvanceCount() { return advanceCount; }
    public void setAdvanceCount(Integer advanceCount) { this.advanceCount = advanceCount; }
}
