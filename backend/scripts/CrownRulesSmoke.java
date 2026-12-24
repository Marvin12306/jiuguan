import cn.jiuguan.achievement.CrownRules;
import cn.jiuguan.achievement.CrownRules.*;
import java.time.Instant;
import java.time.Duration;
import java.util.HashMap;
import java.util.Map;

public class CrownRulesSmoke {
    static final Instant START = Instant.parse("2026-12-19T00:00:00Z");
    static Map<Long,Integer> table(int firstPlayerRank) {
        var ranks = new HashMap<Long,Integer>();
        for (long i=1; i<=8; i++) ranks.put(i, i==1 ? firstPlayerRank : i==firstPlayerRank ? 1 : (int)i);
        return ranks;
    }
    static void check(boolean ok) {
        if (!ok) throw new AssertionError();
    }
    static Result play(Result before, int rank) {
        return CrownRules.settle(START, before==null ? null : before.reign(),
            table(rank), before==null ? Map.of() : before.updates());
    }
    public static void main(String[] args) {
        Result r = play(null,1);
        check(r.change()==Change.CLAIM && r.updates().get(1L).takeovers()==0);
        for(int i=0;i<5;i++) r=play(r,1);
        check(r.change()==Change.DEFEND && r.reign().defenses()==5);
        var absent = new Reign(100,START,2);
        check(CrownRules.settle(START,absent,table(1),Map.of()).reign().equals(absent));
        var expiry = START.plus(Duration.ofDays(7));
        check(!absent.expiredAt(expiry.minusNanos(1)));
        var claim=CrownRules.settle(expiry,absent,table(1),Map.of());
        check(claim.lapsed() && claim.change()==Change.CLAIM && claim.updates().get(1L).takeovers()==0);
        for(int i=0;i<15;i++) {
            r=play(r,8);
            check(r.reign().defenses()==0 && r.change()==Change.TRANSFER);
            r=play(r,1);
        }
        for(int i=0;i<20;i++) r=play(r,2);
        for(int i=3;i<=8;i++) r=play(r,i);
        var p=r.updates().get(1L);
        check(p.topFour()==0 && p.seconds()==0 && p.bestSeconds()==20);
        check(p.tiers().equals(Map.of("throne",3,"kingSlayer",3,"comeback",3,"runnerUp",3,
            "topFour",3,"rollerCoaster",1,"allRanks",1)));
        check(play(null,8).updates().get(1L).tiers().values().stream().allMatch(n->n==0));
        var invalid=table(1);
        invalid.put(2L,1);
        for(int n=8;n>=7;n--) {
            try {
                CrownRules.settle(START,null,invalid,Map.of());
                throw new AssertionError();
            } catch(IllegalArgumentException expected) { /* incomplete or duplicate */ }
            invalid.remove(2L);
        }
        System.out.println("PASS CrownRules");
    }
}
