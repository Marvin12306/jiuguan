package cn.jiuguan;

import cn.jiuguan.common.RecruitingCarConflict;
import java.util.Objects;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.*;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.validation.FieldError;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@SpringBootApplication
public class Application {
    public static void main(String[] args) {
        SpringApplication.run(Application.class, args);
    }
}

@RestControllerAdvice
class ApiErrors {
    record Error(String message) {}

    record CarConflict(String message,String carId) {}

    @ExceptionHandler(RecruitingCarConflict.class)
    ResponseEntity<CarConflict> recruiting(RecruitingCarConflict error) {
        return ResponseEntity.status(HttpStatus.CONFLICT).body(new CarConflict(error.getReason(),error.carId()));
    }

    @ExceptionHandler(ResponseStatusException.class)
    ResponseEntity<Error> status(ResponseStatusException error) {
        return ResponseEntity.status(error.getStatusCode()).body(new Error(error.getReason()));
    }

    @ExceptionHandler(DuplicateKeyException.class)
    ResponseEntity<Error> duplicate() {
        return ResponseEntity.status(HttpStatus.CONFLICT).body(new Error("记录已存在或正在处理中"));
    }

    /** 请求体校验失败：给前端一个能直接显示的中文提示，而不是 Spring 默认的英文 400。 */
    @ExceptionHandler(MethodArgumentNotValidException.class)
    ResponseEntity<Error> invalidBody(MethodArgumentNotValidException error) {
        String message = error.getBindingResult().getFieldErrors().stream()
            .map(FieldError::getDefaultMessage)
            .filter(Objects::nonNull)
            .findFirst()
            .orElse("请求参数不正确");
        return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(new Error(message));
    }

    /** JSON 解析失败（字段类型不对、body 截断）同样给中文提示。 */
    @ExceptionHandler(HttpMessageNotReadableException.class)
    ResponseEntity<Error> unreadableBody() {
        return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(new Error("请求内容格式不正确"));
    }
}
