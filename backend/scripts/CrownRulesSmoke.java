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
    static void otherTableDoesNotInheritDefenses(int version) {
        // A winner with a real earlier defense keeps it, even if another king has ten.
        var once = play(play(null,1),1).updates().get(1L);
        for (int count : new int[]{1,5,10}) {
            var king = new Reign(100,START,count);
            var other = CrownRules.settle(START.plusSeconds(10),king,table(1),Map.of(),version);
            check(other.change()==Change.UNCHANGED && other.reign().equals(king));
            check(other.updates().values().stream().allMatch(p->p.bestDefenses()==0 && p.tiers().get("throne")==0));
            var again = CrownRules.settle(START.plusSeconds(20),king,table(1),other.updates(),version);
            check(again.updates().get(1L).bestDefenses()==0 && again.updates().get(1L).topFour()==2);
            var veteran = CrownRules.settle(START.plusSeconds(30),king,table(1),Map.of(1L,once),version);
            check(veteran.updates().get(1L).bestDefenses()==1);
        }
    }
    public static void main(String[] args) {
        otherTableDoesNotInheritDefenses(1);
        otherTableDoesNotInheritDefenses(CrownRules.CURRENT_VERSION);
        Result r = play(null,1);
        check(r.change()==Change.CLAIM && r.updates().get(1L).takeovers()==0);
        check(r.updates().get(1L).tiers().get("throne")==0);
        int[] throneTiers = {0,1,1,1,1,2,2,2,2,2,3,3};
        for(int i=1;i<throneTiers.length;i++) {
            r=play(r,1);
            check(r.change()==Change.DEFEND && r.reign().defenses()==i);
            check(r.updates().get(1L).tiers().get("throne")==throneTiers[i]);
            if(i==5) {
                // 两次持冠各卫冕五次，不能累加解锁三阶。
                Result second=play(play(r,8),1);
                for(int j=0;j<5;j++) second=play(second,1);
                var progress=second.updates().get(1L);
                check(progress.bestDefenses()==5 && progress.tiers().get("throne")==2);
            }
        }
        var absent = new Reign(100,START,2);
        check(CrownRules.settle(START,absent,table(1),Map.of()).reign().equals(absent));
        var expiry = START.plus(Duration.ofHours(24));
        check(!absent.expiredAt(expiry.minusNanos(1)));
        check(absent.expiredAt(expiry) && absent.expiredAt(expiry.plusSeconds(1)));
        check(CrownRules.settle(expiry.minusSeconds(1),absent,table(1),Map.of()).reign().equals(absent));
        var oldKing = new Reign(1,START,5);
        var defense = CrownRules.settle(expiry.minusSeconds(1),oldKing,table(1),Map.of());
        check(defense.change()==Change.DEFEND && defense.reign().defenses()==6);
        check(!defense.reign().expiredAt(expiry));
        var reclaim = CrownRules.settle(expiry,oldKing,table(1),Map.of());
        check(reclaim.lapsed() && reclaim.change()==Change.CLAIM && reclaim.reign().defenses()==0);
        check(CrownRules.settle(expiry,oldKing,table(1),Map.of(),1).change()==Change.DEFEND);
        check(CrownRules.settle(START.plus(Duration.ofDays(7)),oldKing,table(1),Map.of(),1).lapsed());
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
