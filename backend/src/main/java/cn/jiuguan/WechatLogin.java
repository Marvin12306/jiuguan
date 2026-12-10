package cn.jiuguan;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.net.http.HttpClient;
import java.time.Duration;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.json.JsonMapper;
import cn.jiuguan.dto.AccountWechatSession;
import cn.jiuguan.service.AccountService;

@RestController
@RequestMapping("/api/v1")
class WechatLogin {
    private final AccountService accounts;
    private final String appId;
    private final String secret;
    private final RestClient wechat;
    private final JsonMapper json=JsonMapper.builder().build();

    WechatLogin(AccountService accounts,@Value("${JIUGUAN_WECHAT_APP_ID:}") String appId,
                @Value("${JIUGUAN_WECHAT_APP_SECRET:}") String secret) {
        this.accounts=accounts;
        this.appId=appId;
        this.secret=secret;
        var factory=new JdkClientHttpRequestFactory(HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build());
        factory.setReadTimeout(Duration.ofSeconds(7));
        this.wechat=RestClient.builder().baseUrl("https://api.weixin.qq.com").requestFactory(factory).build();
    }

    record Exchange(@NotBlank @Size(max=256) String code,@Size(max=100) String gameId,@Size(min=10,max=72) String password) {}
    record Binding(@NotBlank @Size(max=256) String code) {}

    @PostMapping("/auth/wechat")
    AccountWechatSession login(@RequestBody @Valid Exchange input) {
        return accounts.wechatLogin(appId,openId(input.code()),input.gameId(),input.password());
    }

    @PutMapping("/me/wechat")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void bind(@RequestBody @Valid Binding input,@RequestHeader(value="Authorization",required=false) String auth) {
        accounts.requireGameId(auth);
        accounts.bindWechat(auth,appId,openId(input.code()));
    }

    private String openId(String code) {
        if(appId.isBlank()||secret.isBlank())
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,"微信快捷登录尚未配置");
        String openId;
        int errorCode;
        try {
            String body=wechat.get().uri(uri->uri.path("/sns/jscode2session")
                .queryParam("appid","{appId}").queryParam("secret","{secret}").queryParam("js_code","{code}")
                .queryParam("grant_type","authorization_code").build(appId,secret,code)).retrieve().body(String.class);
            if(body==null) throw new ResponseStatusException(HttpStatus.BAD_GATEWAY,"微信登录服务返回空响应");
            var reply=json.readTree(body);
            openId=reply.path("openid").asString("");
            errorCode=reply.path("errcode").asInt(0);
        } catch(RestClientException|JacksonException error) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY,"微信登录服务暂不可用");
        }
        if(errorCode==40125 || errorCode==40013)
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,"微信应用配置无效，请联系管理员");
        if(openId.isBlank()||errorCode!=0)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"微信登录凭证无效，请重试");
        return openId;
    }
}
