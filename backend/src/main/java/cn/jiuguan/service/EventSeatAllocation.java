package cn.jiuguan.service;

import cn.jiuguan.common.DrawEntry;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

final class EventSeatAllocation {
    private EventSeatAllocation() {}

    /**
     * Assigns remaining players while respecting fixed seats. A maximum flow prevents a
     * legal-looking choice from leaving any remaining team without a feasible assignment.
     */
    static Optional<List<List<DrawEntry>>> allocate(List<DrawEntry> order, List<Integer> sizes,
                                                    Map<Long, Integer> fixed, int limit) {
        var teams = new LinkedHashMap<Long, List<DrawEntry>>();
        var result = new ArrayList<List<DrawEntry>>();
        var counts = new ArrayList<Map<Long, Integer>>();
        for (int i = 0; i < sizes.size(); i++) {
            result.add(new ArrayList<>());
            counts.add(new LinkedHashMap<>());
        }
        for (var entry : order) {
            Integer table = fixed.get(entry.registration());
            if (table == null) {
                teams.computeIfAbsent(entry.teamId(), key -> new ArrayList<>()).add(entry);
            } else {
                if (result.get(table).size() >= sizes.get(table)
                    || counts.get(table).merge(entry.teamId(), 1, Integer::sum) > limit) return Optional.empty();
                result.get(table).add(entry);
            }
        }

        int firstTable = 1 + teams.size();
        int sink = firstTable + sizes.size();
        int[][] residual = new int[sink + 1][sink + 1];
        int team = 1;
        int remaining = 0;
        for (var roster : teams.entrySet()) {
            int size = roster.getValue().size();
            residual[0][team] = size;
            remaining += size;
            for (int table = 0; table < sizes.size(); table++)
                residual[team][firstTable + table] = limit - counts.get(table).getOrDefault(roster.getKey(), 0);
            team++;
        }
        for (int table = 0; table < sizes.size(); table++)
            residual[firstTable + table][sink] = sizes.get(table) - result.get(table).size();

        for (int flow = 0; flow < remaining; flow++) {
            if (!augment(residual, sink)) return Optional.empty();
        }
        team = 1;
        for (var roster : teams.values()) {
            int offset = 0;
            for (int table = 0; table < sizes.size(); table++) {
                int assigned = residual[firstTable + table][team];
                result.get(table).addAll(roster.subList(offset, offset + assigned));
                offset += assigned;
            }
            team++;
        }
        return Optional.of(result);
    }

    private static boolean augment(int[][] residual, int sink) {
        int[] parent = new int[residual.length];
        Arrays.fill(parent, -1);
        parent[0] = 0;
        var queue = new ArrayDeque<Integer>();
        queue.add(0);
        while (!queue.isEmpty() && parent[sink] == -1) {
            int from = queue.remove();
            for (int to = 1; to < residual.length; to++) {
                if (parent[to] == -1 && residual[from][to] > 0) {
                    parent[to] = from;
                    queue.add(to);
                }
            }
        }
        if (parent[sink] == -1) return false;
        for (int to = sink; to != 0; to = parent[to]) {
            residual[parent[to]][to]--;
            residual[to][parent[to]]++;
        }
        return true;
    }
}
