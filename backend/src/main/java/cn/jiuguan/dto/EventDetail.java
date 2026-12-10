package cn.jiuguan.dto;

import cn.jiuguan.EventTeams;
import cn.jiuguan.PlayerStatistics;
import java.util.List;
import java.util.Map;

/** 赛事详情。tables 是最新一轮的桌，rounds 是全部轮次。 */
public record EventDetail(
    EventView event,
    String myRegistration,
    String drawIssue,
    String cancellationReason,
    List<EventTable> tables,
    List<EventDrawRound> rounds,
    List<EventRegistrant> registrants,
    Map<String, PlayerStatistics.Badges> achievementBadges,
    List<EventTeams.Team> teams,
    List<EventTeamStanding> teamStandings,
    boolean canEdit,
    String editVersion) {}
