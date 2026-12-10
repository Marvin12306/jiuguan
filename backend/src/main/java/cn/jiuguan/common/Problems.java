package cn.jiuguan.common;

import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

/** 统一的业务异常出口，消息直接面向用户，前端会原样展示。 */
public final class Problems {
    private Problems() {}

    public static ResponseStatusException of(HttpStatus status, String message) {
        return new ResponseStatusException(status, message);
    }
}
