package cn.jiuguan.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import java.time.LocalDateTime;

/**
 * 玩家账号。
 *
 * <p>active_game_id 是数据库生成的虚拟列（未关闭时等于小写的 game_id），
 * 只在查询里用，不映射成字段，否则会被写进 INSERT。
 */
@TableName("app_users")
public class AppUser {
    @TableId(type = IdType.AUTO)
    private Long id;
    private String displayName;
    private String gameId;
    private String status;
    private Boolean isPlatformAdmin;
    private Boolean leaderboardAnonymous;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }
    public String getDisplayName() { return displayName; }
    public void setDisplayName(String displayName) { this.displayName = displayName; }
    public String getGameId() { return gameId; }
    public void setGameId(String gameId) { this.gameId = gameId; }
    public String getStatus() { return status; }
    public void setStatus(String status) { this.status = status; }
    public Boolean getIsPlatformAdmin() { return isPlatformAdmin; }
    public void setIsPlatformAdmin(Boolean isPlatformAdmin) { this.isPlatformAdmin = isPlatformAdmin; }
    public Boolean getLeaderboardAnonymous() { return leaderboardAnonymous; }
    public void setLeaderboardAnonymous(Boolean leaderboardAnonymous) { this.leaderboardAnonymous = leaderboardAnonymous; }
    public LocalDateTime getCreatedAt() { return createdAt; }
    public void setCreatedAt(LocalDateTime createdAt) { this.createdAt = createdAt; }
    public LocalDateTime getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(LocalDateTime updatedAt) { this.updatedAt = updatedAt; }
}
