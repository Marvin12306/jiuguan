package cn.jiuguan.service;

import cn.jiuguan.achievement.CrownLedger;
import cn.jiuguan.achievement.CrownViews;

import cn.jiuguan.common.Problems;
import cn.jiuguan.dto.PlayerAchievements;
import cn.jiuguan.dto.PlayerBadges;
import cn.jiuguan.dto.PlayerStreak;
import cn.jiuguan.dto.PlayerStreakSet;
import cn.jiuguan.dto.AchievementDisplaySettings;
import cn.jiuguan.dto.AchievementPresentation;
import cn.jiuguan.mapper.CarRoundMapper;
import cn.jiuguan.mapper.AchievementDisplayMapper;
import cn.jiuguan.mapper.EventGameMapper;
import cn.jiuguan.mapper.PlayerAchievementMapper;
import cn.jiuguan.mapper.PlayerAchievementMapper.Placement;
import cn.jiuguan.mapper.LeaderboardMapper;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

@Service
public class PlayerAchievementService implements ApplicationRunner {
    private final CrownLedger ledger;
    private final CrownViews crowns;
    private static final Set<String> TOGGLEABLE = Set.of("wins", "eighths", "goldenDriver", "belowMao", "sponsor");
    private static final Set<String> PRIMARY = Set.of("wins", "eighths");
    private final PlayerAchievementMapper progress;
    private final AchievementDisplayMapper display;
    private final LeaderboardMapper boards;
    private final CarRoundMapper carRounds;
    private final EventGameMapper eventGames;
    private final String initialReference;

    public PlayerAchievementService(CrownLedger ledger, CrownViews crowns, PlayerAchievementMapper progress, LeaderboardMapper boards,
                                    CarRoundMapper carRounds, EventGameMapper eventGames, AchievementDisplayMapper display,
                                    @Value("${jiuguan.achievements.below-mao-game-id:}") String reference) {
        this.ledger=ledger;
        this.crowns=crowns;
        this.progress = progress;
        this.display = display;
        this.boards = boards;
        this.carRounds = carRounds;
        this.eventGames = eventGames;
        this.initialReference = reference.strip();
    }

    @Override
    @Transactional
    public void run(ApplicationArguments args) {
        // Whichever instance first initializes the database establishes the shared reference.
        if (progress.reference() == null) {
            String reference = validatedReference(initialReference);
            if (progress.initializeReference(reference) == 1) backfillReference(reference);
        }
    }

    public String reference() {
        return progress.reference();
    }

    @Transactional
    public String setReference(String value) {
        String reference = validatedReference(value);
        // The update locks the singleton until the historical awards and setting commit together.
        progress.setReference(reference);
        backfillReference(reference);
        return reference;
    }

    private void backfillReference(String reference) {
        if (!reference.isEmpty()) progress.backfillReferenceAwards(reference, null);
    }

    private static String validatedReference(String value) {
        return "".equals(value) ? value : AccountService.validateGameId(value);
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public void confirmCar(long round, long captain, Long actor) {
        String reference = progress.lockReference();
        var placements = progress.carPlacements(round);
        var ids = Stream.concat(placements.stream().map(Placement::userId), Stream.of(captain))
            .distinct().sorted().toList();
        progress.lockProgress(ids);
        requireConfirmed(carRounds.markConfirmed(round, actor, actor == null));
        record(ids, placements, reference);
        ledger.confirm("car",round,placements);
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public void confirmEvent(long game, long actor) {
        String reference = progress.lockReference();
        var placements = progress.eventPlacements(game);
        var ids = placements.stream().map(Placement::userId).distinct().sorted().toList();
        progress.lockProgress(ids);
        eventGames.confirmResults(game);
        requireConfirmed(eventGames.confirmGame(game, actor));
        record(ids, placements, reference);
        ledger.confirm("event",game,placements);
    }

    // The confirmation trigger has queued exactly one change for a clean player.
    // If an older writer or the migration already queued work, rebuild rather than increment twice.
    private void record(List<Long> ids, List<Placement> placements, String reference) {
        // Leave the trigger's entry queued if a request arrives before bootstrap commits.
        if (reference == null) return;
        int referenceRank = reference.isEmpty() ? 8 : placements.stream()
            .filter(place -> reference.equals(place.gameId())).mapToInt(Placement::placement).min().orElse(8);
        Map<Long, Placement> byUser = new HashMap<>();
        placements.forEach(place -> byUser.put(place.userId(), place));
        for (long user : ids) {
            Integer pending = progress.lockPending(user);
            if (pending == null) continue;
            if (pending > 1) {
                rebuild(user, reference);
                continue;
            }
            Placement place = byUser.get(user);
            if (place != null) {
                progress.record(user, place.placement());
                if (place.placement() > referenceRank) progress.awardBelowReference(user, reference);
            }
            progress.clearPending(user);
        }
    }

    public List<Long> pendingPlayers() {
        return progress.pendingPlayers();
    }

    @Transactional
    public void reconcile(long user) {
        String reference = progress.lockReference();
        if (reference == null) return;
        progress.lockProgress(List.of(user));
        if (progress.lockPending(user) != null) rebuild(user, reference);
    }

    private void rebuild(long user, String reference) {
        progress.replaceStreaks(user, progress.rebuildStreaks(user));
        if (!reference.isEmpty()) progress.backfillReferenceAwards(reference, user);
        progress.clearPending(user);
    }

    private static void requireConfirmed(int updated) {
        if (updated != 1) throw Problems.of(HttpStatus.CONFLICT, "本局已确认或已结束");
    }

    public PlayerAchievements personal(long id, boolean includeHistory) {
        var ids = List.of(id);
        var row = progress.progress(ids).getFirst();
        var current = display.current(ids).getFirst();
        var streaks = new PlayerStreakSet(streak(current.winsCurrent(), current.winsBest()),
            streak(current.eighthsCurrent(), current.eighthsBest()));
        var hidden = display.hidden(ids).stream().map(AchievementDisplayMapper.Hidden::achievement).sorted().toList();
        var primary = display.primaries(ids).getFirst();
        var history = includeHistory ? display.archive(id).stream()
            .map(season -> new PlayerAchievements.ArchivedSeason(season.id(), season.name(), level(season.winsBest()), level(season.eighthsBest())))
            .toList() : List.<PlayerAchievements.ArchivedSeason>of();
        boolean driver = boards.leadingHosts(current.seasonId()).contains(id);
        return new PlayerAchievements(streaks, driver, row.belowMao(), current.season(),
            sponsorPlaces().get(id), hidden, primary.achievement(), primary.presentation(), history);
    }

    @Transactional
    public void setPresentation(long user, AchievementPresentation presentation) {
        if (!presentation.validUpdate()) throw Problems.of(HttpStatus.BAD_REQUEST, "请选择有效的成就展示设置");
        display.updatePresentation(user,presentation);
    }

    @Transactional
    public void setDisplay(long user, AchievementDisplaySettings settings) {
        List<String> keys = settings.hidden();
        if (keys.stream().anyMatch(key -> key == null || !TOGGLEABLE.contains(key)))
            throw Problems.of(HttpStatus.BAD_REQUEST, "请选择有效的成就");
        if (settings.primary() == null || !PRIMARY.contains(settings.primary()))
            throw Problems.of(HttpStatus.BAD_REQUEST, "请选择连冠或连八作为主成就");
        if (settings.replaceCrownSeason() != null) crowns.clearMain(user, settings.replaceCrownSeason());
        display.lockPlayer(user);
        display.setPrimary(user, settings.primary());
        display.clearHidden(user);
        // The selected primary achievement is always public. Older clients can
        // still submit it in the hidden list, so normalize that state here.
        new TreeSet<>(keys).stream()
            .filter(key -> !key.equals(settings.primary()))
            .forEach(key -> display.hide(user, key));
    }

    /** 兼容旧客户端提交的隐藏列表。未选择主成就时沿用连冠。 */
    @Transactional
    public void setHidden(long user, List<String> keys) {
        setDisplay(user, new AchievementDisplaySettings("wins", keys));
    }

    public Map<String, PlayerBadges> badges(List<String> ids, boolean competition) {
        return badgesWithLeaders(ids, competition ? Set.of() : null);
    }

    // 发车榜直接复用同一次查询的名次，避免结算或切季时榜单与徽章来自不同快照。
    Map<String, PlayerBadges> badgesWithLeaders(List<String> ids, Set<Long> rankedLeaders) {
        if (ids.isEmpty()) return Map.of();
        var users = ids.stream().map(Long::valueOf).distinct().toList();
        var hidden = display.hidden(users).stream().collect(Collectors.groupingBy(AchievementDisplayMapper.Hidden::userId,
            Collectors.mapping(AchievementDisplayMapper.Hidden::achievement, Collectors.toSet())));
        var selected = display.primaries(users).stream().collect(Collectors.toMap(
            AchievementDisplayMapper.Primary::userId, preference -> preference));
        var scores = display.current(users);
        if (scores.isEmpty()) return Map.of();
        var current = scores.stream().collect(Collectors.toMap(AchievementDisplayMapper.Current::userId, row -> row));
        var leaders = rankedLeaders != null ? rankedLeaders : boards.leadingHosts(scores.getFirst().seasonId());
        var sponsors = sponsorPlaces();
        var crownsById=crowns.badges(users);
        Map<String, PlayerBadges> badges = new HashMap<>();
        progress.progress(users).forEach(row -> {
            long id = Long.parseLong(row.playerId());
            var disabled = hidden.getOrDefault(id, Set.of());
            var score = current.get(id);
            var preference = selected.get(id);
            if (preference==null || !preference.visible()) return;
            var primary = preference.primaryVisible() ? preference.achievement() : "";
            int wins = !primary.equals("wins") || disabled.contains("wins") ? 0 : level(score.winsBest());
            int eighths = !primary.equals("eighths") || disabled.contains("eighths") ? 0 : level(score.eighthsBest());
            boolean driver = leaders.contains(id) && !disabled.contains("goldenDriver");
            boolean below = !disabled.contains("belowMao") && row.belowMao();
            Integer sponsor = disabled.contains("sponsor") ? null : sponsors.get(id);
            var crown=crownsById.get(id);
            if(crown!=null && !preference.primaryVisible()) crown=crown.withoutMain();
            if(crown!=null && crown.main()!=null) { wins=0; eighths=0; }
            if (wins > 0 || eighths > 0 || driver || below || sponsor != null || crown!=null)
                badges.put(row.playerId(), new PlayerBadges(wins, eighths, driver, below, sponsor,crown,
                    preference.presentation().resolve(wins,eighths,driver,crown,sponsor)));
        });
        return badges;
    }

    private Map<Long, Integer> sponsorPlaces() {
        return display.sponsors().stream().collect(Collectors.toMap(AchievementDisplayMapper.Sponsor::userId,
            AchievementDisplayMapper.Sponsor::place));
    }

    private static int level(long best) {
        if (best >= 5) return 5;
        if (best >= 3) return 3;
        return best >= 2 ? 2 : 0;
    }

    private static PlayerStreak streak(long current, long best) {
        int level = level(best);
        Integer nextGoal = switch (level) {
            case 0 -> 2;
            case 2 -> 3;
            case 3 -> 5;
            default -> null;
        };
        return new PlayerStreak(current, best, level, nextGoal);
    }
}
