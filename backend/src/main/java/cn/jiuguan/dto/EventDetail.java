package cn.jiuguan.dto;

import java.time.Instant;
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
    Map<String, PlayerBadges> achievementBadges,
    List<EventTeam> teams,
    List<EventTeamStanding> teamStandings,
    boolean canEdit,
    String editVersion,
    Map<Integer, Instant> roundStartsAt,
    boolean canEditRoundSchedule,
    EventSeating seating,
    boolean reserveInvitationsOpen,
    Withdrawal withdrawal, String withdrawalVersion) {
    public record Withdrawal(boolean allowed, String label, String message) {}
}
