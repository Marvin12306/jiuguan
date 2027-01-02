"""Run only with two local APIs, the local AI provider, and a fresh migrated test DB.

Set JIUGUAN_API, JIUGUAN_ADMIN_API, JIUGUAN_TEST_DB_NAME and JIUGUAN_TEST_SOCKET.
The API processes need a high test-only authentication rate limit and fast draws.
"""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
import json
import os
from pathlib import Path
import re
import subprocess
import time
from types import SimpleNamespace
from urllib.error import HTTPError
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener
import uuid

from action_snapshot import action_path


player_api = os.environ["JIUGUAN_API"]
admin_api = os.environ["JIUGUAN_ADMIN_API"]
database = os.environ["JIUGUAN_TEST_DB_NAME"]
socket = Path(os.environ["JIUGUAN_TEST_SOCKET"])
if player_api == admin_api or not all(
        re.fullmatch(r"http://(?:127\.0\.0\.1|localhost):[0-9]{1,5}/api/v1", url)
        for url in (player_api, admin_api)):
    raise RuntimeError("Two separate localhost APIs required")
if not (__debug__ and socket.is_socket() and re.fullmatch(r"\w*test\w*", database, re.ASCII | re.I)):
    raise RuntimeError("Require assertions, a disposable test database, and an explicit local MySQL socket")

mysql = ["mysql", "--no-defaults", "--protocol=SOCKET", "--socket="+str(socket), "-uroot", "-BN", database]
prefix = "ai" + uuid.uuid4().hex[:7]
password = "local-ai-regression"


def sql(statement):
    return subprocess.check_output(mysql + ["-e", statement], text=True).strip()


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def call(path, token=None, data=None, expected=200, *, admin=False, method=None):
    base = admin_api if admin else player_api
    method = method or ("GET" if data is None else "POST")
    path = action_path(path, method, lambda url: call(url, token, admin=admin))
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = "Bearer " + token
    body = json.dumps(data).encode() if data is not None else None
    req = Request(base + path, method=method, headers=headers, data=body)
    try:
        response = build_opener(ProxyHandler({}), NoRedirect()).open(req, timeout=15)
    except HTTPError as err:
        response = err
    with response:
        raw = response.read()
        allowed = expected if isinstance(expected, tuple) else (expected,)
        assert response.code in allowed, (method, path, expected, response.code, raw[:400] if response.code >= 400 else "")
        if response.code >= 400:
            return response.code
        return json.loads(raw) if raw else None


def credentials(i):
    return dict(username=prefix + str(i), password=password)


def register(i):
    login = credentials(i)
    call("/auth/register", data={**login, "gameId": login["username"]+"#2026"}, expected=201)
    return call("/auth/login", data=login)["token"]


def generate(token, payload, expected=200, *, admin=False, mode="local"):
    result = call("/admin/ai/generate" if admin else "/ai/generate", token, payload, expected, admin=admin)
    if isinstance(result, dict):
        assert result["mode"] == mode and result["feature"] == payload["feature"]
        assert result["title"] and result["text"] and result["facts"] and result["model"]
        assert result["remaining"] >= 0 and result["generatedAt"]
        # Only the locally assembled, authorized text may contain the name (never the discriminator).
        assert prefix not in json.dumps({k: v for k, v in result.items() if k != "text"}, ensure_ascii=False)
        assert not any(x in result["text"] for x in ("#2026", "请勿回显", "⟦", "⟧", password))
        if payload["feature"] == "assistant":
            assert prefix not in result["text"]
        assert len({fact["key"] for fact in result["facts"]}) == len(result["facts"])
    return result


def fact(result, key):
    return next(item["text"] for item in result["facts"] if item["key"] == key)


def remaining(token, *, admin=False, mode="local"):
    view = call("/admin/ai/status" if admin else "/ai/status", token, admin=admin)
    if view["mode"] != mode:
        raise RuntimeError("Unexpected model provider for smoke test")
    return view["remaining"]


def finish_desks(host, event, ranks=None):
    for desk in call(f"/events/{event}/scores", host)["desks"]:
        game = f"/events/{event}/scores/desks/{desk['id']}/games/{desk['nextGame']}"
        seats = sorted(desk["seats"], key=lambda seat: int(seat["playerId"])) if ranks else desk["seats"]
        assert len(seats) == 8
        for rank, seat in zip(ranks or range(1,9), seats):
            call(game+"/seats/"+seat["id"], host, dict(rank=rank, version=seat["version"]), 204, method="PUT")
        call(game+"/confirm", host, expected=204, method="POST")


def seed(mode="local"):
    """Seed both surfaces with the same games, identities, and configuration tests."""
    if sql("SELECT COUNT(*) FROM app_users") != "0":
        raise RuntimeError("Test database must be empty")
    call("/ai/status", expected=401)
    call("/admin/ai/settings", expected=401, admin=True)
    host = register(0)
    if sql("SELECT game_id FROM app_users") != prefix+"0#2026":
        raise RuntimeError("Player API and test schema do not match")
    assert remaining(host, mode=mode) == 3
    with ThreadPoolExecutor(4) as pool:
        players = [host, *pool.map(register, range(1, 9))]
    admin_player, player, observer = players[1], players[2], players[8]
    admin_id = int(call("/me", admin_player)["id"])
    sql(f"UPDATE app_users SET is_platform_admin=1 WHERE id={admin_id} AND game_id='{prefix}1#2026'")
    admin = call("/auth/login", data=credentials(1), admin=True)["token"]
    assert remaining(admin, admin=True, mode=mode) == 3
    call("/admin/ai/settings", admin_player, expected=401, admin=True)
    call("/admin/ai/logs", host, expected=404)
    with Path(__file__).with_name("initial_season_s1.sql").open() as init:
        subprocess.run(mysql, stdin=init, check=True)
    season = int(sql("SELECT active_season_id FROM community_season_clock WHERE id=1"))
    sql(f"UPDATE community_seasons SET starts_at=UTC_TIMESTAMP()-INTERVAL 4 DAY WHERE id={season}")

    def settings():
        return call("/admin/ai/settings", admin, admin=True)

    def save(current, expected=200, **changes):
        keys = ("enabled", "assistant", "report", "analysis", "daily", "autoDaily", "dailyLimit", "monthlyBudget", "revision")
        payload = {k: current[k] for k in keys}
        return call("/admin/ai/settings", admin, {**payload, **changes}, expected, admin=True, method="PUT")

    initial = settings()
    assert initial["enabled"] and initial["dailyLimit"] == 3 and initial["monthlyBudget"] == 50
    assert initial["spent"] == initial["reserved"] == 0
    save(initial, 400, monthlyBudget=0)
    save(initial, 400, monthlyBudget=0.001)
    save(initial, 400, monthlyBudget=10001)
    save(initial, 400, dailyLimit=0)
    save(initial, 400, dailyLimit=101)
    save(initial, 400, daily=False, autoDaily=True)
    assert settings()["revision"] == initial["revision"]
    print("PASS: isolated services, session isolation, default AI budget and input validation")

    def start_event(label, capacity=8, template=1):
        created = call("/events", host, dict(title=prefix+label, capacity=capacity, templateId=template,
                                            instructions=prefix+" 请勿回显", initialFen=0, instantEvent=True), 201)
        event = int(created["event"]["id"])
        for token in players[:capacity]:
            call(f"/events/{event}/registration", token, {}, 200)
        for _ in range(60):
            desks = call(f"/events/{event}/scores", host)["desks"]
            if desks and desks[0]["open"]:
                return event
            time.sleep(0.25)
        raise RuntimeError("Instant event did not start")

    finished = start_event("完赛")
    # 首局末位的选手接连吃鸡，另一人稳定第七。主办方三局拿到一次第一。
    for ranks in ([1,8,7,2,3,4,5,6], [4,1,7,2,3,5,6,8], [4,1,7,2,3,5,6,8]):
        finish_desks(host, finished, ranks)
    assert call(f"/events/{finished}", host)["event"]["status"] == "results_public"
    live = start_event("进行中")

    # Exercise both edges of the Beijing day. The open game is excluded from all aggregates.
    beijing = timezone(timedelta(hours=8))
    today = datetime.now(beijing).date()
    yesterday = today - timedelta(days=1)
    midnight = datetime.combine(yesterday, datetime.min.time(), beijing).astimezone(timezone.utc)
    for game_no, seconds in enumerate((0, 43200, 86399), 1):
        when = (midnight + timedelta(seconds=seconds)).strftime("%Y-%m-%d %H:%M:%S")
        sql(f"UPDATE event_games SET confirmed_at='{when}' WHERE game_no={game_no} AND status='confirmed'")

    report = dict(feature="report", eventId=str(finished))
    progress = dict(feature="assistant", eventId=live, topic="progress")
    analysis = dict(feature="analysis", season=str(season))
    daily = dict(feature="daily", day=yesterday.isoformat())
    return SimpleNamespace(
        host=host, admin=admin, admin_player=admin_player, player=player, observer=observer,
        finished=finished, live=live, today=today, yesterday=yesterday,
        report=report, progress=progress, analysis=analysis, daily=daily,
        settings=settings, save=save, initial=initial, players=players, start_event=start_event,
    )


if __name__ == "__main__":
    db = seed()
    host, admin, admin_player, player, observer = db.host, db.admin, db.admin_player, db.player, db.observer
    finished, live, today, yesterday = db.finished, db.live, db.today, db.yesterday
    report, progress, analysis, daily = db.report, db.progress, db.analysis, db.daily
    settings, save, initial = db.settings, db.save, db.initial
    generate(player, report, 403)
    generate(player, progress, 403)
    generate(player, daily, 403)
    generate(observer, analysis, 409)
    generate(observer, dict(analysis, season="not-a-season"), 400)
    generate(host, dict(report, eventId=live), 409)
    generate(host, dict(progress, eventId=finished), 409)
    generate(host, dict(progress, topic="publish"), 400)
    generate(admin, dict(daily, day=today.isoformat()), 400, admin=True)
    generate(admin, dict(daily, day=(yesterday-timedelta(days=1)).isoformat()), 409, admin=True)
    assert remaining(host) == remaining(player) == 3
    print("PASS: organizer-only management, no speculative report, empty analysis and daily date gates")

    with ThreadPoolExecutor(4) as pool:
        results = list(pool.map(lambda _: generate(host, report, (200, 409)), range(4)))
    fresh, = [r for r in results if isinstance(r, dict) and not r["cached"]]
    assert "3 局" in fact(fresh, "summary")
    assert prefix+"完赛" in fresh["text"] and all(k in fresh["text"] for k in ("🥇", "🥈", "本场高光", "🎭"))
    assert "绝境翻盘" in fresh["text"] and "连续 3 局拿到第七名" in fresh["text"]
    assert "与冠军仅差 2 分" in fresh["text"]
    assert remaining(host) == 2
    shared = generate(admin, report, admin=True)
    assert shared["cached"] and shared["text"] == fresh["text"] and remaining(admin, admin=True) == 3
    generate(player, report, 403)  # The cache must not bypass the organizer check.
    assert remaining(player) == 3
    print("PASS: concurrent report generation, authorized shared cache and one quota charge")

    generate(host, dict(progress, expectedMode="cloud"), 409)
    generate(host, dict(progress, cacheOnly=True), 409)
    assert remaining(host) == 2
    before = generate(host, progress)
    assert "8 人未报分" in fact(before, "progress")
    desk = call(f"/events/{live}/scores", host)["desks"][0]
    seat = desk["seats"][0]
    call(f"/events/{live}/scores/desks/{desk['id']}/games/1/seats/{seat['id']}",
         host, dict(rank=1, version=seat["version"]), 204, method="PUT")
    after = generate(host, progress)
    assert "7 人未报分" in fact(after, "progress") and not after["cached"]
    assert remaining(host) == 0
    generate(host, analysis, 429)
    assert generate(host, dict(progress, cacheOnly=True))["cached"] and generate(host, report)["cached"]
    assert remaining(host) == 0
    print("PASS: changed progress invalidates cached results; cached reads still work at the daily limit")

    view = generate(player, analysis)
    assert "3 局" in fact(view, "summary") and not view["cached"]
    assert prefix+"2" in view["text"] and "S1" in view["text"] and "玩家风格" in view["text"]
    assert "酒馆老板点评" in view["text"] and "样本还少" in view["text"]
    assert generate(player, dict(analysis, season="current"))["cached"] and remaining(player) == 2
    generate(observer, analysis, 409)  # A cached personal view must never be served to another user.
    news = generate(admin, daily, admin=True)
    assert "3 局" in fact(news, "summary") and "24 人次" in fact(news, "summary")
    assert all(k in news["text"] for k in ("旅行者小酒馆日报", "今日吃鸡王", "今日宿敌", "酒馆老板寄语"))
    assert generate(admin, daily, admin=True)["cached"]
    assert prefix not in sql("SELECT content FROM ai_outputs")
    assert remaining(admin_player) == remaining(admin, admin=True) == 2
    print("PASS: own confirmed season only, yesterday in Beijing and shared cross-surface allowance")

    one_left = save(initial, dailyLimit=2)
    save(initial, 409, enabled=False)
    assert remaining(admin_player) == remaining(admin, admin=True) == 1
    with ThreadPoolExecutor(2) as pool:
        distinct = [pool.submit(generate, admin_player, analysis, (200, 429)),
                    pool.submit(generate, admin, dict(progress, topic="remind"), (200, 429), admin=True)]
        answers = [task.result() for task in distinct]
    assert answers.count(429) == 1 and remaining(admin_player) == 0
    off = save(one_left, enabled=False)
    generate(player, analysis, 503)
    partial = save(off, enabled=True, analysis=False, dailyLimit=10)
    generate(player, analysis, 503)
    assert "20 分" in fact(generate(host, dict(progress, topic="advance")), "final")
    assert "7 人未报分" in fact(generate(host, dict(progress, topic="remind")), "progress")
    assert "补位" in fact(generate(host, dict(progress, topic="reserve")), "limit")
    restored = save(partial, analysis=True, dailyLimit=3)
    assert restored["enabled"] and restored["spent"] == restored["reserved"] == 0
    print("PASS: atomic last allowance across both surfaces, revision conflict, global and feature switches")

    logs = call("/admin/ai/logs?limit=30", admin, admin=True)
    assert {"success", "cached", "denied"} <= {log["status"] for log in logs}
    assert {log["feature"] for log in logs if log["status"] == "success"} == {"assistant", "report", "daily", "analysis"}
    assert not any(log["status"] == "pending" for log in logs)
    assert all(log["cost"] == 0 and "text" not in log and "facts" not in log for log in logs)
    assert len(call("/admin/ai/logs?limit=2", admin, admin=True)) == 2
    assert prefix not in json.dumps(logs)
    audit = call("/admin/audit?kind=ai&action=ai.settings", admin, admin=True)
    assert audit["entries"] and all(row["action"] == "ai.settings" for row in audit["entries"])
    print("PASS: bounded operation logs, no player names, content or billable use")
    sql("""INSERT INTO ai_calls(actor_id,feature,billing_day,fingerprint,mode,model,status,reserved,created_at)
             SELECT actor_id,'analysis',billing_day,REPEAT('a',64),'local','interruption','pending',0,
                    UTC_TIMESTAMP(6)-INTERVAL 5 MINUTE FROM ai_calls WHERE feature='analysis' LIMIT 1""")
    generate(host, report)
    assert sql("SELECT status FROM ai_calls WHERE model='interruption'") == "failed"

    # 昵称变化不得带出已被隐藏的旧称呼，复用短评不扣费。只在上面已检查过的独立空库中运行。
    sql("UPDATE app_users SET leaderboard_anonymous=1")
    for payload in (report, daily):
        hidden = generate(admin, dict(payload, cacheOnly=True), admin=True)
        assert hidden["cached"] and "匿名酒客" in hidden["text"] and not re.search(prefix + r"\d", hidden["text"])
    sql("UPDATE app_users SET leaderboard_anonymous=0")
    assert generate(host, dict(report, cacheOnly=True))["text"] == fresh["text"]
    print("PASS: cached reports and daily digests honor current privacy preferences")

    expanded = save(restored, dailyLimit=20)
    car = call("/cars", host, dict(title="日常汇总", capacity=8), 201)
    path = "/cars/" + car["car"]["id"]
    for mate in db.players[1:8]:
        call(path+"/join", mate, expected=204, method="POST")
    snapshot = call(path, host)
    call(path+"/recruitment", host, dict(locked=True, roundId=snapshot["currentRound"]["id"],
                                         carVersion=snapshot["carVersion"]), 204, method="PUT")
    # 主办方前 3 局赛事 + 17 局日常。最近 20 局恰好 5 次第一、4 次第八。
    for index, target in enumerate([8,8,8,1,1,1,2,7,4,3,5,2,6,4,1,8,2]):
        car = call(path, host)
        game = path+"/rounds/"+car["currentRound"]["id"]
        rows = sorted(car["scores"], key=lambda row: int(row["playerId"]))
        captain = rows.pop(0)
        cut = index % len(rows)
        rows = rows[cut:] + rows[:cut]
        rows.insert(target-1, captain)
        for rank, row in enumerate(rows, 1):
            call(game+"/players/"+row["playerId"], host, dict(rank=rank, version=row["version"]), 204, method="PUT")
        call(game+"/confirm", host, method="POST")
        if index == 6:
            mixed = generate(player, analysis)
            assert not mixed["cached"] and "10 局" in fact(mixed, "summary")
            assert "最近 10 局" in mixed["text"] and "第八名" in mixed["text"] and "最近的手感" in mixed["text"]
            assert "最近 5 局" in fact(mixed, "trend") and "7 局" in fact(mixed, "casual")
            assert "7 局" in fact(generate(host, analysis), "hosting")
        if index != 16:
            call(game+"/next", host, method="POST")
    profile = generate(host, analysis)
    assert not profile["cached"] and all(k in profile["text"] for k in
        ("高风险、高回报型", "最近 20 局", "5 次第一名", "4 次第八名", "合计占 45%", "积分榜上下班"))
    sql("UPDATE car_rounds SET confirmed_at=DATE_SUB(confirmed_at, INTERVAL 1 DAY) WHERE status='confirmed'")
    recap = generate(admin, daily, admin=True)
    assert not recap["cached"] and all(k in recap["text"] for k in
        ("17 局", "136 人次", "今日劳模车夫", "有效发车 17 次", "今日最亮的星", "三连八", "同桌 20 局"))
    print("PASS: mixed-season sample, 45% extremes, daily driver, streaks and same-table duels")

    rule = call("/event-rule-templates", host, dict(title="战队逐轮汇总", singleTable=False, finalKind="fixed_games",
                finalGames=3, teamMode="random", teamSize=2, teammatesTogether=True,
                regularGames=1, advancePerTable=4), 201)
    with ThreadPoolExecutor(4) as pool:
        db.players.extend(pool.map(register, range(9, 16)))
    team = db.start_event("战队赛", 16, rule["id"])
    race = dict(progress, eventId=team, topic="advance")
    assert "前 4 队" in fact(generate(host, race), "rule")
    finish_desks(host, team)
    team_report = dict(report, eventId=team)
    semi = generate(host, team_report)
    assert "第 1 轮战报" in semi["text"] and "冠军" not in semi["text"]
    assert "4 支战队" in fact(semi, "qualified") and "2 局" in fact(semi, "summary")
    assert "整队" in json.dumps(generate(host, dict(race, topic="reserve")), ensure_ascii=False)
    for _ in range(3):
        finish_desks(host, team)
    final = generate(host, team_report)
    assert "🥇 冠军战队" in final["text"] and "🥈 亚军战队" in final["text"]
    assert "5 局" in fact(final, "summary") and "战队" in fact(final, "podium") and not final["cached"]
    save(expanded, dailyLimit=3)
    print("PASS: team advancement, stage and finals reports, no stale qualification text")
