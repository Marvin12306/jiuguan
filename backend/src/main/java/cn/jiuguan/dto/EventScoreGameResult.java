package cn.jiuguan.dto;

/** 选手在某一局的成绩。 */
@com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL)
public record EventScoreGameResult(int game, int rank, int points, Integer table) {}
