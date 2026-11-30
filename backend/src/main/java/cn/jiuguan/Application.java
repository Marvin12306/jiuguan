package cn.jiuguan;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.*;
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

    @ExceptionHandler(Cars.RecruitingCarConflict.class)
    ResponseEntity<CarConflict> recruiting(Cars.RecruitingCarConflict error) {
        return ResponseEntity.status(HttpStatus.CONFLICT).body(new CarConflict(error.getReason(),error.carId));
    }

    @ExceptionHandler(ResponseStatusException.class)
    ResponseEntity<Error> status(ResponseStatusException error) {
        return ResponseEntity.status(error.getStatusCode()).body(new Error(error.getReason()));
    }

    @ExceptionHandler(DuplicateKeyException.class)
    ResponseEntity<Error> duplicate() {
        return ResponseEntity.status(HttpStatus.CONFLICT).body(new Error("记录已存在或正在处理中"));
    }
}
