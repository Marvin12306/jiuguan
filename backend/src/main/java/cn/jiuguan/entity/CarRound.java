package cn.jiuguan.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import java.time.LocalDateTime;

/**
 * 车队的一局。open_car_id 是「每队最多一个未确认局」的生成列，不映射成字段。
 */
@TableName("car_rounds")
public class CarRound {
    @TableId(type = IdType.AUTO)
    private Long id;
    private Long carId;
    private Integer roundNo;
    private String status;
    private LocalDateTime openedAt;
    private LocalDateTime confirmedAt;
    private Long confirmedBy;
    private Boolean automaticallyConfirmed;

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }
    public Long getCarId() { return carId; }
    public void setCarId(Long carId) { this.carId = carId; }
    public Integer getRoundNo() { return roundNo; }
    public void setRoundNo(Integer roundNo) { this.roundNo = roundNo; }
    public String getStatus() { return status; }
    public void setStatus(String status) { this.status = status; }
    public LocalDateTime getOpenedAt() { return openedAt; }
    public void setOpenedAt(LocalDateTime openedAt) { this.openedAt = openedAt; }
    public LocalDateTime getConfirmedAt() { return confirmedAt; }
    public void setConfirmedAt(LocalDateTime confirmedAt) { this.confirmedAt = confirmedAt; }
    public Long getConfirmedBy() { return confirmedBy; }
    public void setConfirmedBy(Long confirmedBy) { this.confirmedBy = confirmedBy; }
    public Boolean getAutomaticallyConfirmed() { return automaticallyConfirmed; }
    public void setAutomaticallyConfirmed(Boolean automaticallyConfirmed) { this.automaticallyConfirmed = automaticallyConfirmed; }
}
