package cn.jiuguan.ai;

import static cn.jiuguan.common.Problems.of;
import static org.springframework.http.HttpStatus.*;

import java.io.IOException;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.net.URI;
import java.net.http.*;
import java.nio.ByteBuffer;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.*;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.*;
import java.util.regex.Pattern;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** 外发白名单只有用途说明与统计事实。密钥、路由、价格均由部署环境控制。 */
@Component
public class AiModel {
    private static final int MAX_OUTPUT=512;
    private static final int KIMI_MAX_OUTPUT=1024; // 同时涵盖推理和最终短评
    private static final String KIMI_URL="https://api.moonshot.cn/v1/chat/completions";
    private static final String FLASH="kimi-k3.2-flash";
    private static final String PRO="kimi-k3.1-pro";
    private static final int MAX_INPUT_BYTES=24000;
    private static final int RESPONSE_BYTES=131072;
    private static final String QWEN_URL="https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions";
    private static final Pattern UNSAFE=Pattern.compile(
        "[<>#@\\p{Cc}\\p{Cf}]|(?i:https?://|www\\.)|[0-9０-９]|(?:第|前|后)[零一二三四五六七八九十百千万两]+|"+
        "已晋级|已淘汰|已夺冠|已封禁|已确认|已发送|已替换|保证晋级|确定晋级");
    private final JsonMapper json=JsonMapper.builder().build();
    private final HttpClient http=HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5))
        .followRedirects(HttpClient.Redirect.NEVER).build();
    private final String provider, mode, name, key;
    private final URI endpoint;
    private final BigDecimal inputPrice, outputPrice, cachedPrice;
    private final boolean kimi;

    public AiModel(@Value("${jiuguan.ai.provider:local}") String configured,
                   @Value("${jiuguan.ai.key:}") String apiKey,
                   @Value("${jiuguan.ai.model:}") String model,
                   @Value("${jiuguan.ai.endpoint:}") String url,
                   @Value("${jiuguan.ai.input-price:}") String input,
                   @Value("${jiuguan.ai.output-price:}") String output,
                   @Value("${jiuguan.ai.cached-price:}") String cached,
                   @Value("${jiuguan.ai.kimi-key-file:}") String kimiKeyFile) {
        provider=configured.trim().toLowerCase(Locale.ROOT);
        boolean local=provider.equals("local"), qwen=provider.equals("qwen");
        kimi=provider.equals("kimi");
        String selected=model.trim();
        if(selected.isEmpty()) selected=kimi?FLASH:qwen?"qwen-plus":"";
        name=local?"酒馆规则摘要":selected.matches("[A-Za-z0-9_./:-]{1,96}")?selected:"";
        String address=url.trim();
        if(address.isEmpty()) address=kimi?KIMI_URL:qwen?QWEN_URL:"";
        endpoint=parseUrl(address);
        boolean flash=kimi && FLASH.equals(name), pro=kimi && PRO.equals(name);
        boolean standard=qwen && name.equals("qwen-plus");
        // 本机密钥文件只用于 Kimi 中国区官方地址，不会流入自定义网关或本地测试服务。
        key=kimi && apiKey.isBlank() && KIMI_URL.equals(address)?readKimiKey(kimiKeyFile):apiKey.trim();
        inputPrice=price(input,flash?"2":pro?"13":standard?"0.8":"0");
        outputPrice=price(output,flash?"8":pro?"68":standard?"2":"0");
        cachedPrice=kimi?price(cached,flash?"0.04":pro?"1.3":"0"):inputPrice;
        boolean ready=!name.isBlank() && endpoint!=null && !key.isBlank() &&
            key.chars().allMatch(c->c>=33 && c<=126) && inputPrice.signum()>0 && outputPrice.signum()>0;
        if(kimi) {
            boolean loopback=endpoint!=null && "127.0.0.1".equals(endpoint.getHost());
            ready=ready && (flash || pro) && (KIMI_URL.equals(address) || loopback) &&
                cachedPrice.signum()>0 && cachedPrice.compareTo(inputPrice)<=0;
        }
        mode=local?"local":ready && (qwen || kimi || provider.equals("compatible"))?"cloud":"unavailable";
    }

    private static String readKimiKey(String file) {
        if(file.isBlank()) return "";
        try {
            Path path=Path.of(file);
            if(!Files.isRegularFile(path) || Files.size(path)>4096) return "";
            return Files.readString(path).strip();
        } catch(IOException | IllegalArgumentException | SecurityException ignored) {
            return "";
        }
    }

    private static BigDecimal price(String raw,String fallback) {
        String value=raw.isBlank()?fallback:raw.trim();
        if(!value.matches("[0-9]{1,5}(\\.[0-9]{1,6})?")) return BigDecimal.ZERO;
        return new BigDecimal(value);
    }

    private static URI parseUrl(String value) {
        try {
            URI uri=URI.create(value);
            // 明文只允许本机的模拟服务。地址来自进程环境，禁止前端请求覆盖。
            boolean local="127.0.0.1".equals(uri.getHost()) && "http".equals(uri.getScheme());
            if(uri.getHost()==null || uri.getUserInfo()!=null || uri.getFragment()!=null || uri.getQuery()!=null ||
              (!"https".equals(uri.getScheme()) && !local)) return null;
            return uri;
        } catch(IllegalArgumentException e) {return null;}
    }

    String provider() { return provider; }
    String mode() { return mode; }
    String name() { return name; }
    boolean keyConfigured() { return !key.isEmpty(); }

    record Plan(String fingerprint, String base, byte[] body, BigDecimal hold, boolean story, boolean stageReport) {}
    record Outcome(String status,String text,int input,int output,BigDecimal cost,String message) {
        static Outcome interrupted(BigDecimal hold) {
            return new Outcome("uncertain",null,0,0,hold,"服务响应或用量不明，暂按预占金额记账");
        }
    }

    private BigDecimal cost(int input,int output,int hits) {
        // K3 默认 5 分钟缓存写入与未命中同价，写入和命中都已包含在输入总数中。
        return inputPrice.multiply(BigDecimal.valueOf(input-hits))
            .add(cachedPrice.multiply(BigDecimal.valueOf(hits)))
            .add(outputPrice.multiply(BigDecimal.valueOf(output)))
            .movePointLeft(6).setScale(8,RoundingMode.CEILING);
    }

    private String digest(Object data) {
        try {
            byte[] bytes=json.writeValueAsBytes(data);
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
        } catch(NoSuchAlgorithmException ex) {throw new IllegalStateException(ex);}
    }

    Plan plan(String feature,String topic,AiFacts.Context context) {
        AiStory story=context.story();
        // 排名、事件等数据由本地拼装。指纹不可序列化含有真实称呼的映射。
        String key=digest(List.of(kimi?"kimi-brief-v2":"brief-v1",provider,name,
            mode.equals("cloud")?endpoint.toString():"",feature,topic,
            story==null?context:List.of("story-v1",context.scope(),context.version(),context.facts(),
                story.signature(),story.brief(),story.localLine())));
        StringJoiner body=new StringJoiner("\n");
        for(var fact:context.facts()) body.add(fact.title()+"　"+fact.text());
        boolean stageReport=feature.equals("report") && !context.scope().endsWith(":final");
        String base=story==null?"【"+context.title()+"】\n"+body:story.localLine();
        if(mode.equals("local")) return new Plan(key,base,null,BigDecimal.ZERO,story!=null,stageReport);
        if(!mode.equals("cloud")) throw of(SERVICE_UNAVAILABLE,"云端模型未配置完整");
        String instruction;
        if(story!=null) {
            String task=switch(feature) {
                case "analysis" -> "给玩家本人写酒馆老板点评。用‘你’称呼对方，抓住最有趣的表现反差，拿酒馆里的物件或积分榜开个善意的玩笑。"+
                    "比如起伏明显时可以说‘别人来酒馆是为了上分，你来酒馆是为了让积分榜上下班。’请根据风格另写新句，样本少时只欢迎新客。";
                case "report" -> "给社群赛事战报写一段有现场感的幽默开场白。选一个真实看点，不提前剧透下方的奖牌榜，"+
                    (context.scope().endsWith(":final")?"比如分差很小时可以拿老板差点把奖杯递错桌来打趣。":
                        "比赛还没结束，只写本轮晋级的气氛，不得出现冠军、夺冠、登顶、奖杯或最终结果。");
                case "daily" -> "给酒馆日报写一句有梗的老板寄语，呼应当日最有趣的事实。"+
                    "像群友在收桌时接话，不用客套总结，别挖苦输家。";
                default -> throw new IllegalStateException("未知稿件类型");
            };
            instruction="你是旅行者小酒馆的老板。"+task+
                "只写一两句中文，口语自然，约三十至六十字。具体数据、榜单、称呼和标题由系统另行排版。"+
                "不要写名字、数值、序数、名次、日期、格式标记或链接，不复述输入，不捏造操作、阵容、实际对话或胜负过程。"+
                "不用‘建议、继续保持、再接再厉’这类套话。";
        } else {
            String task=switch(topic) {
                case "remind" -> "给参赛选手写一段友好的群内催报提醒，不点名。";
                case "advance" -> "向主办方解释应核对的晋级条件，不能代替系统裁定。";
                case "reserve" -> "提醒主办方如何核对递补顺序和意向，不直接指定人员。";
                default -> "提示主办方下一步最需要关注的赛事进度。";
            };
            instruction="你是酒馆战棋社群赛事助理。"+task+
                "下面只有脱敏统计，系统会另外原样附上所有具体数字和结论。只写一段简体中文、约六十字的解读，"+
                "勿重复标题、数字、名次或人名，勿使用阿拉伯数字、链接、Markdown。禁止编造事实，禁止声称已执行任何操作。";
            if(kimi) instruction+="只输出一句或两句连贯的纯文本，不要换行。不可写具体数量、序数、百分比、日期、桌号、名次，"+
                "也不要用中文数字替代。不要重复“已确认”“已晋级”等状态词。只写当前需要做的事，具体桌号和人数将由系统展示。";
        }
        var payload=new LinkedHashMap<String,Object>();
        payload.put("model",name);
        payload.put("messages",List.of(Map.of("role","system","content",instruction),
            Map.of("role","user","content",story!=null?story.brief():body.toString())));
        payload.put("stream",false);
        if(kimi) {
            // K3 采样参数固定。只使用最终 content，不向浏览器或日志返回 reasoning_content。
            payload.put("reasoning_effort","low");
            payload.put("max_completion_tokens",KIMI_MAX_OUTPUT);
        } else {
            payload.put("max_tokens",MAX_OUTPUT);
            payload.put("temperature",0.4);
            if(provider.equals("qwen")) payload.put("enable_thinking",false);
        }
        byte[] encoded=json.writeValueAsBytes(payload);
        if(encoded.length>MAX_INPUT_BYTES) throw of(BAD_REQUEST,"统计内容过长，暂不能生成");
        // 使用 UTF-8 字节数加协议余量估计输入上限，返回后以实际 usage 冲销差额。
        return new Plan(key,base,encoded,cost(encoded.length+1024,kimi?KIMI_MAX_OUTPUT:MAX_OUTPUT,0),story!=null,stageReport);
    }

    Outcome generate(Plan plan) {
        if(plan.body()==null)
            return new Outcome("success",plan.story()?plan.base():plan.base()+"\n\n本地规则摘要 · 请核对后分享",0,0,BigDecimal.ZERO,"本地规则摘要");
        try {
            var request=HttpRequest.newBuilder(endpoint).timeout(Duration.ofSeconds(20))
                .header("Content-Type","application/json").header("Authorization","Bearer "+key)
                .POST(HttpRequest.BodyPublishers.ofByteArray(plan.body())).build();
            // 限制响应大小，超时和不确定状态不自动重试，防止重复扣费。
            var response=http.sendAsync(request,info->new LimitedBody());
            try {
                var reply=response.get(25,TimeUnit.SECONDS);
                return decode(plan,reply.statusCode(),reply.body());
            } finally {
                if(!response.isDone()) response.cancel(true);
            }
        } catch(InterruptedException e) {
            Thread.currentThread().interrupt();
            return Outcome.interrupted(plan.hold());
        } catch(Exception e) {
            return Outcome.interrupted(plan.hold());
        }
    }

    /** 在订阅流上限制大小。完整读取也受超时控制，不把阻塞的输入流交给公共线程池。 */
    private static final class LimitedBody implements HttpResponse.BodySubscriber<byte[]> {
        private final HttpResponse.BodySubscriber<byte[]> delegate=HttpResponse.BodySubscribers.ofByteArray();
        private Flow.Subscription subscription;
        private int remaining=RESPONSE_BYTES;
        @Override public CompletionStage<byte[]> getBody() {return delegate.getBody();}
        @Override public void onSubscribe(Flow.Subscription s) {
            subscription=s;
            delegate.onSubscribe(s);
        }
        @Override public void onNext(List<ByteBuffer> buffers) {
            for(var buffer:buffers) {
                if(buffer.remaining()>remaining) {
                    subscription.cancel();
                    delegate.onError(new IllegalArgumentException("模型回复过长"));
                    return;
                }
                remaining-=buffer.remaining();
            }
            delegate.onNext(buffers);
        }
        @Override public void onComplete() {delegate.onComplete();}
        @Override public void onError(Throwable error) {delegate.onError(error);}
    }

    private static int optionalCount(JsonNode node) {
        if(node.isMissingNode()) return 0;
        return node.isIntegralNumber() && node.canConvertToInt()?node.asInt():-1;
    }

    private static int kimiCachedInput(JsonNode usage,int input) {
        var details=usage.path("prompt_tokens_details");
        if(!details.isMissingNode() && !details.isObject()) return -1;
        var nested=details.path("cached_tokens");
        var legacy=usage.path("cached_tokens");
        int hits=optionalCount(nested.isMissingNode()?legacy:nested);
        int writes=optionalCount(details.path("cache_write_tokens"));
        if(!legacy.isMissingNode() && optionalCount(legacy)!=hits) return -1;
        if(hits<0 || writes<0 || hits>input || writes>input-hits) return -1;
        return hits;
    }

    private Outcome decode(Plan plan,int status,byte[] body) {
        if(Set.of(400,401,403,404,413,422,429).contains(status))
            return new Outcome("failed",null,0,0,BigDecimal.ZERO,"模型服务拒绝请求（HTTP "+status+"）");
        if(status!=200 || body.length>RESPONSE_BYTES) return Outcome.interrupted(plan.hold());
        var root=json.readTree(body);
        var usage=root.path("usage");
        var prompt=usage.path("prompt_tokens");
        var completion=usage.path("completion_tokens");
        if(!prompt.isIntegralNumber() || !completion.isIntegralNumber() ||
            !prompt.canConvertToInt() || !completion.canConvertToInt()) return Outcome.interrupted(plan.hold());
        int input=prompt.asInt(), output=completion.asInt();
        if(input<=0 || output<=0 || input>1_000_000 || output>1_000_000) return Outcome.interrupted(plan.hold());
        var choice=root.path("choices").path(0);
        String text=choice.path("message").path("content").asString("").strip()
            .replace('\r',' ').replace('\n',' ');
        int hits=kimi?kimiCachedInput(usage,input):0;
        if(hits<0) return Outcome.interrupted(plan.hold());
        var actual=cost(input,output,hits);
        if(!choice.path("finish_reason").asString("").equals("stop") || text.isBlank() || text.length()>480)
            return new Outcome("failed",null,input,output,actual,"模型未返回完整的短评，请查看原始统计");
        // “前四率”是项目已有的指标名。仅放行指标本身，后接的百分数、名次、裁定仍须拦截。
        String checked=plan.story()?text.replace("前四率","") : text;
        if(plan.stageReport() && text.matches(".*(冠军|夺冠|登顶|捧杯|奖杯|最终结果).*"))
            return new Outcome("failed",null,input,output,actual,"轮次战报不能提前宣布最终结果");
        var unsafe=UNSAFE.matcher(checked);
        if(text.contains(key) || unsafe.find()) {
            String reason="解读包含受限格式";
            if(!text.contains(key)) {
                String match=unsafe.group();
                if(match.matches("[0-9０-９]")) reason="解读重复给出数字";
                else if(match.matches("[第前后].*")) reason="解读包含次序或名次表述";
                else if(match.startsWith("已") || match.endsWith("晋级")) reason="解读包含未经核对的状态";
            }
            return new Outcome("failed",null,input,output,actual,reason+"，请查看原始统计");
        }
        return new Outcome("success",plan.story()?text:plan.base()+"\n\n"+text+"\n\nAI 生成 · "+name+" · 请核对后分享",
            input,output,actual,kimi?"按 Kimi 用量计费，输入缓存命中 "+hits+" tokens":"按模型返回用量计费");
    }
}
