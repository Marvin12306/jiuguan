package cn.jiuguan.ai;

import java.util.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** 每份报告仅在当前请求内持有昵称。调用模型和持久化缓存均不需要这个映射。 */
final class AiStory {
    private static final Pattern SLOT = Pattern.compile("⟦(\\d+)⟧");
    private static final Pattern ID = Pattern.compile("[#＃]\\s*[0-9０-９]{3,}");
    private static final Pattern CONTROL = Pattern.compile("[\\p{Cc}\\p{Cf}\\p{Zl}\\p{Zp}]+");
    private final List<AiFacts.Fact> sections = new ArrayList<>();
    private final List<String> names = new ArrayList<>();
    private final Map<Long,String> players = new LinkedHashMap<>();
    private final Map<String,Integer> duplicates = new HashMap<>();
    private final StringJoiner hints = new StringJoiner("。");
    private String localLine;

    private static String safe(String raw) {
        String plain=ID.matcher(Objects.toString(raw,"")).replaceAll("");
        return CONTROL.matcher(plain).replaceAll(" ").replace('⟦','〔').replace('⟧','〕').strip();
    }

    String label(String value) {
        String display=safe(value);
        names.add(display.isBlank()?"未命名":display);
        return "⟦"+(names.size()-1)+"⟧";
    }

    String player(long userId,String name,boolean anonymous) {
        return players.computeIfAbsent(userId,ignored->{
            String display=anonymous?"匿名酒客":safe(name);
            if(display.isEmpty()) display="酒馆常客";
            int count=duplicates.merge(display,1,Integer::sum);
            return label(count==1?display:display+"（"+count+"）");
        });
    }

    void add(String key,String title,String text) {
        sections.add(new AiFacts.Fact(key,title,Objects.toString(text,"").strip()));
    }
    void hint(String text) {
        if(text!=null && !text.isBlank()) hints.add(text);
    }
    void quip(String text) {localLine=text;}
    String brief() {return hints.toString();}
    String localLine() {return Objects.requireNonNullElse(localLine,"酒馆的门还开着，下局见！");}
    List<AiFacts.Fact> signature() {return List.copyOf(sections);}

    private String fill(String template) {
        return SLOT.matcher(template).replaceAll(m->Matcher.quoteReplacement(names.get(Integer.parseInt(m.group(1)))));
    }

    String render(String feature,String line,String source) {
        StringJoiner result=new StringJoiner("\n\n");
        for(var part:sections) {
            String first=fill(part.title());
            if("report".equals(feature) && "title".equals(part.key())) first+="\n"+line;
            result.add(first+(part.text().isEmpty()?"":"\n"+fill(part.text())));
        }
        result.add(switch(feature) {
            case "report" -> "🍻 感谢各位旅店常客，下次酒馆见！";
            case "daily" -> "📢 酒馆老板寄语\n"+line;
            default -> "🍺 酒馆老板点评\n"+line;
        });
        return result+"\n\n"+source;
    }
}
