package cn.jiuguan.dto;

import java.util.List;

public record EventSeating(String mode, Integer firstRoundTeamLimit, int stage,
                           boolean open, boolean canFill, Integer myTable, List<Table> tables) {
    public record Table(int number, int capacity, int occupied) {}
}
