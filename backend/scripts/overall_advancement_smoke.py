"""Run against an isolated, writable test database after starting Spring Boot."""
import json
import os
import subprocess
import time
import uuid
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from action_snapshot import action_path

base = os.getenv("JIUGUAN_API", "http://127.0.0.1:8080/api/v1")
prefix = uuid.uuid4().hex[:10]


def call(path, method="GET", body=None, token=None, expected=200):
    path = action_path(path, method, lambda url: call(url, token=token))
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = "Bearer " + token
    request = Request(base + path, method=method, headers=headers,
                      data=json.dumps(body).encode() if body is not None else None)
    try:
        response = urlopen(request, timeout=10)
    except HTTPError as error:
        response = error
    with response:
        data = response.read()
        assert response.code in (expected if isinstance(expected, tuple) else (expected,)), (path, response.code, data.decode())
        return response.code if isinstance(expected, tuple) else json.loads(data) if data else None


def player(index):
    login = {"username": prefix + str(index), "password": "local-event-test-password"}
    call("/auth/register", "POST", {**login, "gameId": login["username"]+"#2026"}, expected=201)
    return call("/auth/login", "POST", login)["token"]


qualifiers = [player(i) for i in range(24)]
# 只读旁观者：接口一律要求登录，原先的匿名读取改用这个账号。
viewer = player("viewer")
# 跨桌晋级：让第 1 桌有五人进入全场前八，确保不会按每桌四人截取。
overall = dict(title="全场总积分晋级", singleTable=False, regularGames=2, advanceTotals="8",
               finalKind="fixed_games", finalGames=1)
owner = qualifiers[0]
def save_rule(status, **changes):
    return call("/event-rule-templates", "POST", {**overall, **changes}, owner, status)

save_rule(400, advancePerTable=4)
save_rule(400, singleTable=True)
for invalid in ("", "16", "8,8", "12,8", "8,16,8"):
    save_rule(400, advanceTotals=invalid)
save_rule(400, suggestedCapacity=16, advanceTotals="16,8")
save_rule(400, suggestedCapacity=23)
planned = save_rule(201, suggestedCapacity=24, advanceTotals="16， 8")
assert planned["advanceTotals"] == "16,8" and planned["suggestedCapacity"] == 24
save_rule(409, title="同规则", advanceTotals="16,8")
rule = save_rule(201)
assert rule["advancePerTable"] is None and rule["advanceTotals"] == "8"
options = dict(title="全场积分联调", capacity=16, templateId=rule["id"], initialFen=0, instructions="跨桌排名")
# 固定分桌的个人总分赛允许不满整桌，但参赛人数必须多于首轮晋级名额。
call("/events","POST",{**options,"capacity":8},owner,400)
assert call("/events","POST",{**options,"capacity":15},owner,201)["event"]["capacity"] == 15
path = "/events/" + call("/events","POST",options,owner,201)["event"]["id"]
for token in qualifiers[:16]:
    call(path+"/registration","POST",token=token)
for attempt in range(50):
    board = call(path+"/scores",token=owner)
    if len(board["desks"]) == 2 and board["desks"][0]["open"]:
        break
    time.sleep(.25)
assert len(board["desks"]) == 2, board
expected = set()
for index, desk in enumerate(board["desks"]):
    expected.update(seat["name"] for seat in desk["seats"][:3 if index else 5])
    for number in (1,2):
        game = path+"/scores/desks/"+desk["id"]+"/games/"+str(number)
        ranks = [5,4,3,2,1,6,7,8] if not index and number == 2 else range(1,9)
        for seat, rank in zip(desk["seats"], ranks):
            call(game+"/seats/"+seat["id"],"PUT",{"rank":rank,"version":0},owner,204)
        call(game+"/confirm","POST",token=owner,expected=204)
    if not index:
        assert all(row["advanced"] is None for row in call(path+"/scores", token=viewer)["history"][0]["standings"])
        assert all(s["advanced"] is None for s in call(path, token=viewer)["rounds"][0]["tables"][0]["seats"])
tables = call(path, token=viewer)["rounds"][0]["tables"]
assert all(t["advanceTotal"] == 8 and t["advanceCount"] == 0 for t in tables)
assert {s["displayName"] for t in tables for s in t["seats"] if s["advanced"]} == expected
assert {row["name"] for t in call(path+"/scores", token=viewer)["history"] for row in t["standings"] if row["advanced"]} == expected
assert {s["name"] for s in call(path+"/scores",token=owner)["desks"][0]["seats"]} == expected
print("PASS: overall points select 5+3 after all desks finish, mutually exclusive quotas")

# 多轮团队赛使用本轮战队总分，检验后续分桌读取的是该轮名额。
teams = save_rule(201, title="团队全场积分", teamMode="random", teamSize=2, teammatesTogether=True, regularGames=1,
                  advanceTotals="16,8", advanceByTeamScore=True)
options.update(capacity=24, templateId=teams["id"], seatingMode="random")
call("/events","POST",{**options,"capacity":22},owner,400)
path = "/events/" + call("/events","POST",options,owner,201)["event"]["id"]
for token in qualifiers:
    call(path+"/registration","POST",token=token)
for attempt in range(50):
    if call(path+"/scores",token=owner)["desks"]:
        break
    time.sleep(.25)
for stage, quota in enumerate((16,8,None), 1):
    board = call(path+"/scores",token=owner)
    assert board["stageNo"] == stage and len(board["desks"]) == 4-stage
    active = call(path, token=viewer)
    route = active["schedule"]
    assert len(route)==3 and route[stage-1]["state"]=="ready"
    assert all(r["state"]=="completed" for r in route[:stage-1])
    assert all(r["state"]=="upcoming" for r in route[stage:])
    assert active["event"]["teammatesTogether"] and active["tables"] == active["rounds"][stage-1]["tables"]
    assert len(active["tables"]) == 4-stage
    for table in active["tables"]:
        names = [seat["teamName"] for seat in table["seats"]]
        assert len(names)==8 and len(set(names))==4 and all(names.count(name)==2 for name in names)
    for desk in board["desks"]:
        game = path+"/scores/desks/"+desk["id"]+"/games/1"
        for rank, seat in enumerate(desk["seats"],1):
            call(game+"/seats/"+seat["id"],"PUT",{"rank":rank,"version":0},owner,204)
        call(game+"/confirm","POST",token=owner,expected=204)
    result = call(path, token=viewer)
    assert result["schedule"][stage-1]["state"]=="completed"
    assert all(d["confirmedGames"]==1 for d in result["schedule"][stage-1]["desks"])
    tables = result["rounds"][stage-1]["tables"]
    assert all(t["advanceTotal"] == quota for t in tables)
    if quota:
        selected = [s for t in tables for s in t["seats"] if s["advanced"]]
        assert len(selected) == quota and len({s["teamName"] for s in selected}) == quota//2
        points = [r for r in result["teamStandings"] if r["round"] == stage]
        assert min(r["points"] for r in points if r["advanced"]) >= max(r["points"] for r in points if not r["advanced"])
assert len(call(path+"/scores", token=viewer)["results"]) == 8
print("PASS: team totals advance whole teams through 24 -> 16 -> 8 and settle the final")

# 智能轮换：只在换桌节点等待全桌，确认后仍按报名选手累加。
from concurrent.futures import ThreadPoolExecutor
from collections import Counter

builtins = {t["code"]: t for t in call("/event-rule-templates", token=viewer) if t["code"].startswith("rotation_")}
assert len(builtins) == 4 and all(t["rotationEvery"] == 1 for t in builtins.values())
save_rule(400, advanceTotals=None, advancePerTable=4, rotationEvery=1)
save_rule(400, rotationEvery=2)
rotating = save_rule(201, regularGames=3, rotationEvery=2)
save_rule(409, regularGames=3, rotationEvery=2)
save_rule(201, regularGames=3, rotationEvery=1)

def test_rotation(template, team=False):
    frequency = template["rotationEvery"]
    count = template["regularGames"]
    config = dict(options, capacity=16, templateId=template["id"])
    if team:
        config["firstRoundTeamLimit"] = 1
    else:
        config.pop("seatingMode")
    url = "/events/" + call("/events","POST",config,owner,201)["event"]["id"]
    for token in qualifiers[:16]:
        call(url+"/registration","POST",token=token)
    def scores():
        return call(url+"/scores",token=owner)
    for _ in range(60):
        if scores()["desks"]:
            break
        time.sleep(.25)
    earned = Counter()
    originals = {}
    confirmed = {}
    def check_details(board):
        if not team:
            assert all("members" not in row for row in board["leaderboard"])
            return
        actual = {}
        for row in board["leaderboard"]:
            assert len(row["members"]) == 2
            assert sum(m["points"] for m in row["members"]) == row["points"]
            assert sum(len(m["games"]) for m in row["members"]) == row["games"]
            for member in row["members"]:
                assert member["points"] == sum(g["points"] for g in member["games"])
                for g in member["games"]:
                    key = member["name"],g["game"]
                    assert key not in actual
                    actual[key] = (row["name"], g["table"], g["rank"], g["points"])
        assert actual == confirmed
    for n in range(1,count+1):
        board = scores()
        assert board["rotationEvery"] == frequency and len(board["desks"]) == 2
        assert board["qualifyingPlaces"] == (4 if team else 8)
        before = board["desks"]
        for i, desk in enumerate(before):
            assert desk["open"] and desk["nextGame"] == n
            assert sum(s["captain"] for s in desk["seats"]) == 1
            if team:
                assert len({s["teamName"] for s in desk["seats"]}) == 8
            game = f'{url}/scores/desks/{desk["id"]}/games/{n}'
            for rank, seat in enumerate(desk["seats"],1):
                originals[seat["name"],n] = desk["number"]
                earned[seat["teamName"] if team else seat["name"]] += 9 if rank == 1 else 9-rank
                call(game+"/seats/"+seat["id"],"PUT",{"rank":rank,"version":0},owner,204)
            unconfirmed = scores()
            check_details(unconfirmed)
            assert sum(row["points"] for row in unconfirmed["leaderboard"]) == (2*(n-1)+i)*37
            if i and n == frequency:
                def confirm(_):
                    return call(game+"/confirm","POST",token=owner,expected=(204,409))
                with ThreadPoolExecutor(2) as pool:
                    assert sorted(pool.map(confirm, range(2))) == [204,409]
            else:
                call(game+"/confirm","POST",token=owner,expected=204)
            if team:
                for rank,seat in enumerate(desk["seats"],1):
                    confirmed[seat["name"],n] = (seat["teamName"],desk["number"],rank,9 if rank==1 else 9-rank)
            if not i:
                mid = scores()
                check_details(mid)
                if team and n == 1:
                    assert all(sorted(len(m["games"]) for m in r["members"]) == [0,1] for r in mid["leaderboard"])
                assert {r["name"]:r["points"] for r in mid["leaderboard"]} == earned
                if n < count and n % frequency == 0:
                    assert mid["desks"][0]["waitingForTables"] and not mid["desks"][0]["open"]
                    call(f'{url}/scores/desks/{desk["id"]}/games/{n+1}/seats/'+seat["id"],"PUT",{"rank":1,"version":0},owner,409)
        after = scores()
        assert all(g["table"] == originals[row["name"],g["game"]] for t in after["history"]
                   for row in t["standings"] for g in row["games"])
        if n < count:
            check_details(after)
            assert {r["name"]:r["points"] for r in after["leaderboard"]} == earned
            first, new = before[0]["seats"], after["desks"][0]["seats"]
            if n % frequency == 0:
                assert not {s["id"] for s in first} & {s["id"] for s in new}
                if n == frequency and not team:
                    assert len({s["name"] for s in first} & {s["name"] for s in new}) == 4
            else:
                assert [s["id"] for s in first] == [s["id"] for s in new]
    assert len(after["desks"]) == 1 and after["rotationEvery"] is None
    winners = {s["teamName"] if team else s["name"] for s in after["desks"][0]["seats"]}
    assert min(earned[w] for w in winners) >= max(v for k,v in earned.items() if k not in winners)
    print("PASS: rotation", frequency, "team",team,"barrier, concurrent confirm, standings, history and final")

test_rotation(rotating)
test_rotation(builtins["rotation_cup"])
test_rotation(builtins["rotation_teams"],True)

# 32 人大师赛，验证晋级后积分清零，终局不再轮换。
masters = builtins["rotation_masters"]
roster = qualifiers + [player(i) for i in range(24,32)]
path = "/events/" + call("/events","POST",dict(title="轮换大师赛", capacity=32, instructions="回归",
                       templateId=masters["id"]),owner,201)["event"]["id"]
for token in roster:
    call(path+"/registration","POST",token=token)
for _ in range(60):
    if call(path+"/scores",token=owner)["desks"]:
        break
    time.sleep(.25)
for stage, size in [(1,32),(2,16)]:
    for number in range(1,6):
        board = call(path+"/scores",token=owner)
        assert board["stageNo"] == stage and len(board["desks"]) == size//8
        assert sum(s["points"] for s in board["leaderboard"]) == 37*(size//8)*(number-1)
        for desk in board["desks"]:
            game = f'{path}/scores/desks/{desk["id"]}/games/{number}'
            for rank, seat in enumerate(desk["seats"],1):
                call(game+"/seats/"+seat["id"],"PUT",{"rank":rank,"version":0},owner,204)
            call(game+"/confirm","POST",token=owner,expected=204)
    after = call(path+"/scores",token=owner)
    rows = [r for table in after["history"] if table["stage"]==stage for r in table["standings"]]
    assert sorted(r["overallPlace"] for r in rows)==list(range(1,size+1))
    if os.getenv("JIUGUAN_TEST_SOCKET"):
        event_id = int(path.rsplit("/", 1)[1])
        sql = f"""SELECT entry.game_id_snapshot, score.overall_place, score.advanced
                  FROM event_stage_standings score JOIN event_stages stage ON stage.id=score.stage_id
                  JOIN event_draws draw ON draw.stage_id=stage.id AND draw.status='published'
                  JOIN event_draw_entries entry ON entry.draw_id=draw.id AND entry.registration_id=score.registration_id
                  WHERE score.event_id={event_id} AND stage.stage_no={stage} ORDER BY score.overall_place"""
        stored = subprocess.check_output(["mysql","--no-defaults","-uroot","--socket="+os.environ["JIUGUAN_TEST_SOCKET"],
            "-BN",os.environ["JIUGUAN_TEST_DB_NAME"],"-e",sql], text=True).splitlines()
        assert stored == [f'{row["name"]}\t{row["overallPlace"]}\t{int(row["advanced"])}'
                          for row in sorted(rows, key=lambda row: row["overallPlace"])]
    assert all(r["advanced"]==(r["overallPlace"]<=size//2) and len(r["games"])==5 for r in rows)
assert after["stageNo"]==3 and after["rotationEvery"] is None and after["checkThreshold"]==16
print("PASS: 32 -> 16 -> 8, 5 games per qualifier, round reset and fixed BO5 check final")
