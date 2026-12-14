package cn.jiuguan.service;

import cn.jiuguan.mapper.EventSeatingMapper.Meeting;
import cn.jiuguan.mapper.EventSeatingMapper.Seat;
import java.util.HashSet;
import java.util.List;
import java.util.stream.IntStream;

public class SmartRotationSmoke {
    public static void main(String[] args) {
        var seats = IntStream.rangeClosed(1, 16)
            .mapToObj(id -> new Seat(id, (id - 1) / 8 + 1, (id - 1) % 8 + 1, id, id, null)).toList();
        var current = new Meeting(1, 2, 2);
        var history = List.of(new Meeting(0, 2, 1), current, new Meeting(1, 17, 1));
        var rotated = SmartRotation.arrange(seats, history, 8, 42);
        if (!rotated.equals(SmartRotation.arrange(seats, List.of(current), 8, 42))
                || !new HashSet<>(rotated).equals(new HashSet<>(seats)))
            throw new AssertionError("Retired registrations affected rotation");
        System.out.println("PASS: retired registrations ignored, active seats preserved");
    }
}
