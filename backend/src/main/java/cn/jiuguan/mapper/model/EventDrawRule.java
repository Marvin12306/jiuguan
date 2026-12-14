package cn.jiuguan.mapper.model;

/**
 * 抽签用的赛制参数。custom 表示这是自建赛制或带 check 赛制的模板，
 * 这类赛制的分桌可行性要额外校验。
 */
public record EventDrawRule(
    Long version,
    Integer regular,
    Integer advance,
    String advanceTotals,
    Boolean single,
    Integer finalGames,
    Integer threshold,
    Boolean custom) {}
