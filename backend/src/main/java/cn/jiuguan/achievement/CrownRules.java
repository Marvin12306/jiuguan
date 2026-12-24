package cn.jiuguan.achievement;

import java.time.Duration;
import java.time.Instant;
import java.util.HashMap;
import java.util.Map;
import java.util.Objects;
import java.util.Set;

/** Pure season transition. Input is one complete, deduplicated table in settlement order. */
public final class CrownRules {
    private CrownRules() {}

    private static final Set<Integer> RANKS = Set.of(1,2,3,4,5,6,7,8);
    private static final Duration INACTIVITY = Duration.ofDays(7);

    public enum Change { CLAIM, DEFEND, TRANSFER, UNCHANGED }

    public record Reign(long holder, Instant lastPlayed, int defenses) {
        public Reign {
            if (holder <= 0 || defenses < 0) throw new IllegalArgumentException("无效王冠状态");
            Objects.requireNonNull(lastPlayed);
        }

        public boolean expiredAt(Instant at) {
            return !at.isBefore(lastPlayed.plus(INACTIVITY));
        }
    }

    public record Progress(int lastRank, int rankMask, int takeovers, int bestDefenses,
                           int comebacks, int topFour, int bestTopFour,
                           int seconds, int bestSeconds, boolean rollerCoaster) {
        public static final Progress EMPTY = new Progress(0,0,0,0,0,0,0,0,0,false);

        private Progress play(int rank, boolean takeover, int defenses) {
            int four = rank <= 4 ? topFour + 1 : 0;
            int second = rank == 2 ? seconds + 1 : 0;
            return new Progress(rank, rankMask | (1 << (rank - 1)),
                takeovers + (takeover ? 1 : 0), Math.max(bestDefenses, defenses),
                comebacks + (lastRank == 8 && rank == 1 ? 1 : 0),
                four, Math.max(bestTopFour, four), second, Math.max(bestSeconds, second),
                rollerCoaster || (lastRank == 1 && rank == 8));
        }

        /** Tier 0 is locked. The live crown is read separately from Reign. */
        public Map<String,Integer> tiers() {
            return Map.of("kingSlayer", tier(takeovers,1,5,15),
                "throne", tier(bestDefenses,1,3,5),
                "comeback", tier(comebacks,1,5,10),
                "topFour", tier(bestTopFour,5,10,20),
                "runnerUp", tier(bestSeconds,2,3,5),
                "rollerCoaster", rollerCoaster ? 1 : 0,
                "allRanks", rankMask == 255 ? 1 : 0);
        }
    }

    private static int tier(int count, int first, int second, int third) {
        return count >= third ? 3 : count >= second ? 2 : count >= first ? 1 : 0;
    }

    /** Only the eight participating players are returned. A lapse precedes the new claim. */
    public record Result(Reign reign, boolean lapsed, Change change, Map<Long,Progress> updates) {}

    public static Result settle(Instant at, Reign previous, Map<Long,Integer> ranks,
                                Map<Long,Progress> progress) {
        Objects.requireNonNull(at);
        if (ranks.size() != 8 || !Set.copyOf(ranks.values()).equals(RANKS)
                || ranks.keySet().stream().anyMatch(id -> id <= 0))
            throw new IllegalArgumentException("需要八名不同选手和完整的 1 至 8 名");
        if (previous != null && at.isBefore(previous.lastPlayed()))
            throw new IllegalArgumentException("结算时间早于最近一次持冠对局");
        long winner = ranks.entrySet().stream().filter(e -> e.getValue() == 1)
            .findFirst().orElseThrow().getKey();
        boolean lapsed = previous != null && previous.expiredAt(at);
        Change change;
        Reign next;
        if (previous == null || lapsed) {
            change = Change.CLAIM;
            next = new Reign(winner, at, 0);
        } else if (!ranks.containsKey(previous.holder())) {
            change = Change.UNCHANGED;
            next = previous;
        } else if (previous.holder() == winner) {
            change = Change.DEFEND;
            next = new Reign(winner, at, previous.defenses() + 1);
        } else {
            change = Change.TRANSFER;
            next = new Reign(winner, at, 0);
        }
        var updates = new HashMap<Long,Progress>();
        ranks.forEach((id,rank) -> updates.put(id,
            progress.getOrDefault(id, Progress.EMPTY).play(rank,
                rank == 1 && change == Change.TRANSFER, rank == 1 ? next.defenses() : 0)));
        return new Result(next, lapsed, change, Map.copyOf(updates));
    }
}
