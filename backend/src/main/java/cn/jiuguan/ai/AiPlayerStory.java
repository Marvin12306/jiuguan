package cn.jiuguan.ai;

import cn.jiuguan.mapper.model.PlayerSummaryRow;
import java.util.List;
import java.util.Locale;

/** 只按该赛季最近至多二十局起一个趣味称呼，不推断玩家的阵容、偏好或操作。 */
final class AiPlayerStory {
    private record Style(String label,String observation,String quip) {}

    private static boolean frequentExtremes(int count, long wins, long eighths) {
        return count>=5 && wins>=2 && eighths>=2 && (wins+eighths)*5>=count*2;
    }

    private static Style style(int count, long wins, long eighths, long top, long seconds) {
        if(count<5) return new Style("初来试杯", "样本还少，先记下这几局，等战绩本再厚一点再看。",
            "战绩本才翻开，老板先把你常坐的那把椅子留着。");
        if(frequentExtremes(count,wins,eighths))
            return new Style("高风险、高回报型","两头都坐得勤，中间的位置倒是留给了别人。",
                "别人来酒馆是为了上分，你来酒馆是为了让积分榜上下班。");
        if(seconds>=2 && seconds*4>=count && seconds>wins)
            return new Style("王座旁听生","只差一步就能吃鸡的对局有 "+seconds+" 局，亚军比冠军还常见。",
                "奖杯还没递过来，老板已经认得你伸手的姿势了。");
        if(wins*4>=count)
            return new Style("吃鸡常客型","至少四分之一的对局，你都把鸡端回了家。",
                "厨房刚把菜单翻开，你已经把招牌鸡点上了。");
        if(top*10>=count*7)
            return new Style("稳健上分型","最近至少七成对局打进前四，稳定性是这段成绩最亮眼的地方。",
                "老板帮你把椅子挪到了积分榜上半区，省得每局都搬。");
        if(eighths*4>=count)
            return new Style("逆风追分型","这段时间逆风局偏多，至少四分之一的对局落在末位。",
                "这几局你提前回来帮老板看店了，下回记得晚点再来。");
        if(top*2>=count) return new Style("稳中求进型","至少一半对局守住前四。接下来可以留意，有多少次把前四变成了吃鸡。",
            "进了上半区，厨房的香味就飘过来了。下回记得把鸡也带走。");
        return new Style("蓄势追分型","最近进前四的局数还不到一半。可以挑最接近前四的一局，回想从哪一轮开始拉开了差距。",
            "酒馆给你留了靠窗的位置，下次争取坐到奖杯旁边。");
    }

    static AiStory build(long actor,String display,String season,PlayerSummaryRow row,List<Integer> recent,
                         List<String> observations) {
        var story=new AiStory();
        int count=recent.size();
        long first=recent.stream().filter(r->r==1).count();
        long last=recent.stream().filter(r->r==8).count();
        long second=recent.stream().filter(r->r==2).count();
        long top=recent.stream().filter(r->r<=4).count();
        var style=style(count,first,last,top,second);
        String period=story.label(season)+(season.endsWith("赛季")?"":" 赛季");
        String title="🍺 "+story.player(actor,display,false)+" · "+period+"分析";
        story.add("title",title,"玩家风格 · "+style.label());
        if(count>0) {
            String snapshot="最近 "+count+" 局中，你拿了 "+first+" 次第一名，也收获了 "+last+" 次第八名。";
            String average=String.format(Locale.ROOT,"%.2f",recent.stream().mapToInt(Integer::intValue).average().orElseThrow());
            story.add("recent","🎲 最近的你",snapshot+"\n"+(first+last>0?"第一和第八合计占 "+rate(first+last,count)+"。":"")
                +"平均名次 "+average+"，前四率 "+rate(top,count)+"。"+style.observation());
            if(count>=10) {
                int half=count/2;
                long now=recent.subList(0,half).stream().filter(r->r<=4).count();
                long prior=recent.subList(half,half*2).stream().filter(r->r<=4).count();
                String change=now==prior?"前后两段持平。":(now>prior?"多守住了 ":"少守住了 ")+Math.abs(now-prior)+" 局前四。";
                story.add("trend","📈 最近的手感","最近 "+half+" 局有 "+now+" 局前四，此前 "+half+" 局有 "+prior+" 局。"+change
                    +streak(recent));
            }
        }
        long games=row.casualGames()+row.competitionGames();
        long wins=row.casualWins()+row.competitionWins();
        long upper=row.casualTopFour()+row.competitionTopFour();
        String seasonStats="共 "+games+" 局，吃鸡 "+wins+" 次，吃鸡率 "+rate(wins,games)+"，前四率 "+rate(upper,games)+"。";
        if(row.casualGames()>0) seasonStats+="\n"+stats("日常内战",row.casualGames(),row.casualPoints(),row.casualTopFour());
        if(row.competitionGames()>0) seasonStats+="\n"+stats("正式赛事",row.competitionGames(),row.competitionPoints(),row.competitionTopFour());
        story.add("season","📜 全赛季成绩单",seasonStats);
        // 两段前四率相同，并不代表名次稳定。大起大落时只给点评提供同一个明确的笑点。
        if(frequentExtremes(count,first,last)) {
            story.hint("你要调侃的玩家吃鸡和垫底都很频繁，名次反差很大。只写积分榜两端来回跑的反差，"
                +"不要讲稳定或趋势，不要猜测玩家的选择，不要用筹码、赌博、下注等比喻。用一个短句，把笑点放在句尾");
        } else {
            story.hint(String.join("。",observations));
            story.hint("本期趣味风格为"+style.label()+"。前四率的变化不等于每局名次波动，勿据此推断打法");
        }
        story.quip(style.quip());
        return story;
    }

    private static String streak(List<Integer> recent) {
        int high=0,low=0,bestHigh=0,bestLow=0;
        for(int rank:recent) {
            high=rank<=4?high+1:0;
            low=rank>4?low+1:0;
            bestHigh=Math.max(high,bestHigh);
            bestLow=Math.max(low,bestLow);
        }
        if(bestLow==0) return "\n这 "+bestHigh+" 局全部打进前四。";
        if(bestHigh==0) return "\n这 "+bestLow+" 局还没进过前四。";
        return "\n这段时间最长连续 "+bestHigh+" 局前四，最长连续 "+bestLow+" 局后四。";
    }
    private static String stats(String label,long games,long points,long top) {
        return label+" · "+games+" 局 "+points+" 分，场均 "+String.format(Locale.ROOT,"%.2f",(double)points/games)
            +" 分，前四率 "+rate(top,games)+"。";
    }
    private static String rate(long n,long total) {
        return String.format(Locale.ROOT,"%.1f",n*100d/total).replaceFirst("\\.0$","")+"%";
    }
}
