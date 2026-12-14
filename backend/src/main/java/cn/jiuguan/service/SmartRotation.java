package cn.jiuguan.service;

import cn.jiuguan.mapper.EventSeatingMapper.Seat;
import cn.jiuguan.mapper.EventSeatingMapper.Meeting;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Random;

/** 从合法的当前座位出发，反复交换两个桌位。优先减少重复对手，再压低多次相遇的代价。 */
final class SmartRotation {
    private SmartRotation() {}

    static List<Seat> arrange(List<Seat> seats, List<Meeting> history, int teamLimit, long seed) {
        int n = seats.size();
        if (n < 16 || n % 8 != 0) throw new IllegalStateException("轮换须满桌");
        var index = new HashMap<Long, Integer>();
        var order = new ArrayList<Integer>();
        for (int i = 0; i < n; i++) {
            index.put(seats.get(i).registration(), i);
            order.add(i);
        }
        int[][] costs = new int[n][n];
        for (var pair : history) {
            Integer first = index.get(pair.firstPlayer()), second = index.get(pair.secondPlayer());
            if (first == null || second == null) continue;
            costs[first][second] = costs[second][first] = 1000 + pair.times() * pair.times()
                + (first / 8 == second / 8 ? 1 : 0);
        }
        var random = new Random(seed);
        var slots = new ArrayList<>(order);
        for (int pass = 0; pass < 8; pass++) {
            boolean changed = false;
            Collections.shuffle(slots, random);
            for (int i : slots) {
                int best = 0, target = i;
                for (int j : slots) {
                    if (i / 8 == j / 8) continue;
                    int delta = change(order, seats, costs, i, j, teamLimit)
                              + change(order, seats, costs, j, i, teamLimit);
                    if (delta < best) {
                        best = delta;
                        target = j;
                    }
                }
                if (target != i) {
                    Collections.swap(order, i, target);
                    changed = true;
                }
            }
            if (!changed) break;
        }
        for (int i = 0; i < n; i += 8) Collections.shuffle(order.subList(i, i + 8), random);
        return order.stream().map(seats::get).toList();
    }

    private static int change(List<Integer> order, List<Seat> seats, int[][] costs,
                              int out, int in, int teamLimit) {
        int a = order.get(out), b = order.get(in), delta = 0, teammates = 0;
        Long team = seats.get(b).teamId();
        for (int k = out / 8 * 8; k < out / 8 * 8 + 8; k++) {
            if (k == out) continue;
            int other = order.get(k);
            if (team != null && team.equals(seats.get(other).teamId()) && ++teammates >= teamLimit)
                return 100000;
            delta += costs[b][other] - costs[a][other];
        }
        return delta;
    }
}
