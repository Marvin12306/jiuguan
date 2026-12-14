package cn.jiuguan.dto;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/** 自建赛制模板。singleTable 为真时不需要 regularGames / advancePerTable。 */
public record EventTemplateCreate(
    @NotBlank @Size(max = 160) String title,
    @NotNull Boolean singleTable,
    @Min(1) @Max(20) Integer regularGames,
    @Min(1) @Max(7) Integer advancePerTable,
    String advanceTotals,
    Integer suggestedCapacity,
    Integer rotationEvery,
    @NotNull @Pattern(regexp = "fixed_games|points_threshold|check_bo5") String finalKind,
    @Min(1) @Max(20) Integer finalGames,
    @Min(1) @Max(100) Integer finalThreshold,
    @Min(1) @Max(100) Integer checkThreshold,
    @Pattern(regexp = "individual|random|free") String teamMode,
    @Min(2) @Max(8) Integer teamSize,
    Boolean teammatesTogether,
    Boolean advanceByTeamScore) {}
