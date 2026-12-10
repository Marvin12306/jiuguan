package cn.jiuguan.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;

/** 战队。表名与 dto 的 EventTeam 冲突，所以类名带 Entity 后缀。 */
@TableName("event_teams")
public class EventTeamEntity {
    @TableId(type = IdType.AUTO)
    private Long id;
    private Long eventId;
    private String name;

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }
    public Long getEventId() { return eventId; }
    public void setEventId(Long eventId) { this.eventId = eventId; }
    public String getName() { return name; }
    public void setName(String name) { this.name = name; }
}
