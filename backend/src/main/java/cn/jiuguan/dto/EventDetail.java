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
    List<EventScheduleRound> schedule,
    boolean canEditRoundSchedule,
    EventSeating seating,
    boolean reserveInvitationsOpen,
    boolean canAddReserve,
    boolean reserveSignupOpen,
    CutoffPlan cutoffPlan,
    Withdrawal withdrawal, String withdrawalVersion) {
    /** 仅主办方与管理员可查看。不可缩桌时不签发确认版本。 */
    public record CutoffPlan(int tables, int players, List<String> toWaitlist, String issue, String snapshot) {}
    public record Withdrawal(boolean allowed, String label, String message) {}
}
