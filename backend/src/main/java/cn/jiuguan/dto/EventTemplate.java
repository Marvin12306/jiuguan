package cn.jiuguan.dto;

/**
 * 赛制模板。finalKind 为 check_bo5 时表示 BO5 抢分赛：库里存的是 fixed_games + final_games=5，
 * checkThreshold 有值才算 check 赛制，读取时归一成 check_bo5 返回。
 */
public record EventTemplate(
    int id,
    String code,
    int version,
    String title,
    int regularGames,
    Integer advancePerTable,
    String advanceTotals,
    Integer suggestedCapacity,
    Integer rotationEvery,
    String finalKind,
    Integer finalGames,
    Integer finalThreshold,
    boolean singleTable,
    String sourceUrl,
    boolean custom,
    Integer checkThreshold,
    String teamMode,
    Integer teamSize,
    Boolean teammatesTogether,
    boolean advanceByTeamScore) {}
