package cn.jiuguan.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import java.time.LocalDateTime;

/**
 * 车队成员。active_user_id 是数据库生成的虚拟列（未下车时等于 user_id），
 * 只在查询里用，不映射成字段，否则会被写进 INSERT。
 */
@TableName("car_members")
public class CarMember {
    @TableId(type = IdType.AUTO)
    private Long id;
    private Long carId;
    private Long userId;
    private LocalDateTime joinedAt;
    private LocalDateTime leftAt;
    private String removalKind;
    private Long removedBy;

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }
    public Long getCarId() { return carId; }
    public void setCarId(Long carId) { this.carId = carId; }
    public Long getUserId() { return userId; }
    public void setUserId(Long userId) { this.userId = userId; }
    public LocalDateTime getJoinedAt() { return joinedAt; }
    public void setJoinedAt(LocalDateTime joinedAt) { this.joinedAt = joinedAt; }
    public LocalDateTime getLeftAt() { return leftAt; }
    public void setLeftAt(LocalDateTime leftAt) { this.leftAt = leftAt; }
    public String getRemovalKind() { return removalKind; }
    public void setRemovalKind(String removalKind) { this.removalKind = removalKind; }
    public Long getRemovedBy() { return removedBy; }
    public void setRemovedBy(Long removedBy) { this.removedBy = removedBy; }
}
