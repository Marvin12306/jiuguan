"""Run against an isolated, writable test database after starting Spring Boot."""
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
import json
import os
import time
import uuid
from datetime import datetime, timedelta, timezone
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


players = [player(i) for i in range(10)]
# 只读旁观者：接口一律要求登录，原先的匿名读取改用这个账号。
# 名字不带数字前缀，避免被脚本里按「prefix+序号」反查选手的逻辑误认成参赛者。
viewer = player("viewer")
deadline = datetime.now(timezone.utc) + timedelta(seconds=9)
body = {"title": "赛事联调杯", "capacity": 8, "templateId": 1, "instructions": "测试报名和截止分桌",
        "signupClosesAt": deadline.isoformat(), "startsAt": (deadline+timedelta(seconds=1)).isoformat(),
        "initialFen": 30000}
path = "/events/" + call("/events", "POST", body, players[0], 201)["event"]["id"]
single = call(path, token=viewer)["schedule"]
assert len(single)==1 and single[0]["finalRound"] and single[0]["tableCount"]==1
assert single[0]["advancePlayers"] is None and single[0]["state"]=="signup"
initial_refresh=call(path+"/refresh-version", token=viewer)
assert initial_refresh["signupOpen"] and not initial_refresh["started"]
assert call(path+"/refresh-version", token=viewer)==initial_refresh
for token in players[1:9]:
    assert call(path+"/registration", "POST", token=token)["status"] == "confirmed"
assert call(path+"/registration", "POST", token=players[9])["status"] == "waitlisted"
assert call(path+"/refresh-version", token=viewer)["revision"]!=initial_refresh["revision"]
roster=call(path, token=viewer)["registrants"]
assert call(path, token=players[9])["withdrawal"]["label"]=="取消候补"
assert call(path, token=players[1])["withdrawal"]["label"]=="取消报名"
assert len(roster)==9 and (roster[-1]["displayName"],roster[-1]["status"])==(prefix+"9#2026","waitlisted")
assert all(row["status"]=="confirmed" for row in roster[:-1])
waiting_version=call(path,token=players[9])["withdrawalVersion"]
call(path+"/registration?", "DELETE", token=players[1], expected=409)
call(path+"/registration", "DELETE", token=players[1], expected=204)
call(path+"/registration?snapshot="+waiting_version,"DELETE",token=players[9],expected=409)
assert call(path, token=players[9])["myRegistration"] == "confirmed"
roster=call(path, token=viewer)["registrants"]
assert len(roster)==8 and (roster[-1]["displayName"],roster[-1]["status"])==(prefix+"9#2026","confirmed")
assert not any(row["displayName"]==prefix+"1#2026" for row in roster)
sponsor = {"requestKey": "sponsor-smoke", "amountFen": 10000, "anonymous": True}
call(path+"/sponsors", "POST", sponsor, players[2], 204)
call(path+"/sponsors", "POST", sponsor, players[2], 204)
assert call(path, token=viewer)["event"]["poolFen"] == 30000
pending = [row for row in call(path+"/sponsors", token=players[0]) if row["status"] == "pending"]
assert len(pending) == 1
confirm_path = path+"/sponsors/"+pending[0]["id"]+"/confirm"
call(confirm_path, "POST", token=players[2], expected=403)
call(confirm_path, "POST", token=players[0], expected=204)
call(confirm_path, "POST", token=players[0], expected=204)
assert call(path, token=viewer)["event"]["poolFen"] == 40000
reward_path=path+"/rewards"
cash={"rank":1,"kind":"cash","amountFen":25000}
call(reward_path,"POST",cash,players[2],403)
call(reward_path,"POST",{**cash,"amountFen":40001},players[0],409)
call(reward_path,"POST",cash,players[0],204)
call(reward_path,"POST",{"rank":1,"kind":"goods","goodsName":"冠军徽章","quantity":1},players[0],204)
assert not call(reward_path, token=viewer)["locked"] and call(reward_path, token=viewer)["allocatedFen"]==25000

for attempt in range(32):
    detail = call(path, token=viewer)
    if detail["event"]["status"] == "drawn":
        break
    time.sleep(0.5)
assert detail["event"]["status"] == "drawn", detail
assert len(detail["tables"]) == 1 and len(detail["tables"][0]["seats"]) == 8
assert all(seat["displayName"] != prefix+"1#2026" for seat in detail["tables"][0]["seats"])
call(path+"/registration", "POST", token=players[1], expected=409)
time.sleep(1)
assert call(path, token=viewer)["tables"] == detail["tables"]
print("PASS: publish, capacity and waitlist promotion, sponsorship idempotency, automatic draw and deadline rejection")

time.sleep(1)
locked_plan=call(reward_path,token=players[0])
assert locked_plan["locked"] and not locked_plan["editable"] and not locked_plan["payoutEditable"]
call(reward_path,"POST",{"rank":2,"kind":"cash","amountFen":10000},players[0],409)
call(reward_path+"/payouts/1","PUT",{"status":"issued"},players[0],409)
call(path+"/sponsors","POST",{**sponsor,"requestKey":"after-lock"},players[2],409)
for number in range(1,4):
    board=call(path+"/scores", token=players[0])
    desk=board["desks"][0]
    assert board["pointsThreshold"]==20 and board["gameLimit"] is None
    assert desk["nextGame"]==number and desk["open"] and not desk["complete"]
    game=path+"/scores/desks/"+desk["id"]+"/games/"+str(number)
    call(game+"/confirm","POST",token=players[0],expected=409)
    before_scores=call(path+"/refresh-version", token=viewer)
    assert before_scores["started"] and not before_scores["signupOpen"]
    for rank,seat in enumerate(desk["seats"],1):
        call(game+"/seats/"+seat["id"],"PUT",{"rank":rank,"version":0},players[0],204)
    call(game+"/seats/"+desk["seats"][1]["id"],"PUT",{"rank":1,"version":0},players[0],409)
    assert call(path+"/refresh-version", token=viewer)["revision"]!=before_scores["revision"]
    public_history=call(path+"/scores", token=viewer)["history"]
    assert len(public_history)==(0 if number==1 else 1)
    if public_history:
        assert len(public_history[0]["standings"][0]["games"])==number-1
    listed=call(path+"/scores",token=players[0])["desks"][0]
    assert 1 in listed["seats"][1]["occupiedRanks"] and 1 not in listed["seats"][0]["occupiedRanks"]
    if number==1:
        first_seat=game+"/seats/"+desk["seats"][0]["id"]
        call(first_seat+"?rank=1&version=1","DELETE",token=players[1],expected=403)
        call(first_seat+"?rank=2&version=1","DELETE",token=players[0],expected=409)
        call(first_seat+"?rank=1&version=1","DELETE",token=players[0],expected=204)
        assert call(path+"/scores",token=players[0])["desks"][0]["seats"][0]["rank"] is None
        call(game+"/confirm","POST",token=players[0],expected=409)
        call(first_seat,"PUT",{"rank":1,"version":2},players[0],204)
        call(game+"/confirm?snapshot="+listed["scorecardVersion"],"POST",token=players[0],expected=409)
        call(game+"/confirm?","POST",token=players[0],expected=409)
    call(game+"/confirm","POST",token=players[0],expected=204)
    if number==1:
        call(first_seat+"?rank=1&version=1","DELETE",token=players[0],expected=409)
assert call(path, token=viewer)["event"]["status"]=="results_public"
published=call(path+"/scores", token=viewer)
results=published["results"]
winner=published["history"][0]["standings"][0]
assert winner["points"]==27 and winner["advanced"] is None
assert winner["games"]==[{"game":n,"rank":1,"points":9} for n in range(1,4)]
winner_token=next(token for token in players if call("/me",token=token)["gameId"]==winner["name"])
stats=call("/me/stats",token=winner_token)
assert stats["eventsPlayed"]==1 and stats["competition"]=={"games":3,"points":27,"wins":3,"topFour":3}
assert stats["casual"]["points"]==0
assert stats["achievements"]["streaks"]["wins"]=={"current":3,"best":3,"unlockedAt":3,"nextGoal":5}
assert stats["achievements"]["casual"]==stats["achievements"]["competition"]==stats["achievements"]["streaks"]
winner_id=call("/me",token=winner_token)["id"]
assert call("/leaderboards?mode=competition", token=viewer)[0]=={
    "rank":1,"name":winner["name"],"anonymous":False,"points":27,"games":3
}
assert results[0]["playerId"]==winner_id
assert call(path, token=viewer)["achievementBadges"][winner_id]=={"wins":3,"eighths":0,"background":"wins"}
assert len(results)==8 and results[0]["points"]==27 and results[0]["rank"]==1
assert call(reward_path,token=players[0])["payoutEditable"]
payouts=call(reward_path, token=viewer)["payouts"]
assert len(payouts)==2 and all(p["name"]==results[0]["name"] for p in payouts)
payout=reward_path+"/payouts/"+payouts[0]["id"]
call(payout,"PUT",{"status":"issued"},players[2],403)
call(payout,"PUT",{"status":"issued","note":"线下发放已核对"},players[0],204)
call(payout,"PUT",{"status":"issued"},players[0],204)
call(payout,"PUT",{"status":"pending"},players[0],409)
assert call(reward_path, token=viewer)["payouts"][0]["status"]=="issued"
assert call(reward_path, token=viewer)["payouts"][0]["note"] is None
print("PASS: reward budget, plan lock, final payout generation and issue audit")

print("PASS: organizer report, whole-table confirmation, 20-point final and public results")
result_event=path

# The first event gave one player three wins and another three eighth places.
# Extend both streaks by playing casual car games and then interrupt them.
last_id = results[-1]["playerId"]
car = call("/cars","POST",{"title":"跨赛场成就回归","capacity":8},players[2],201)
car_path = "/cars/"+car["car"]["id"]
captain_token = players[2]
for token in players[3:10]:
    call(car_path+"/join","POST",token=token,expected=204)
snapshot=call(car_path,token=captain_token)
call(car_path+"/recruitment","PUT",{"locked":True,"roundId":snapshot["currentRound"]["id"],"carVersion":snapshot["carVersion"]},captain_token,204)
round_view = car["currentRound"]
last_token = next(token for token in players[2:10] if call("/me",token=token)["id"]==last_id)
call("/me/achievements/display","PUT",{"primary":"eighths","hidden":[]},last_token,204)
for number in range(1,4):
    round_path = car_path+"/rounds/"+round_view["id"]
    seats = call(car_path,token=captain_token)["scores"]
    middle = [s["playerId"] for s in seats if s["playerId"] not in (winner_id,last_id)]
    order = [winner_id,*middle,last_id] if number<3 else [last_id,*middle,winner_id]
    for seat in seats:
        pid = seat["playerId"]
        call(round_path+"/players/"+pid,"PUT",{"rank":order.index(pid)+1,"version":seat["version"]},captain_token,204)
    call(round_path+"/confirm","POST",token=captain_token)
    if number<3:
        for token,key in [(winner_token,"wins"),(last_token,"eighths")]:
            streak = call("/me/achievements",token=token)["streaks"][key]
            assert streak["current"]==3+number and streak["unlockedAt"]==(3 if number==1 else 5)
        round_view = call(round_path+"/next","POST",token=captain_token)
    else:
        for token,key,pid in [(winner_token,"wins",winner_id),(last_token,"eighths",last_id)]:
            streak = call("/me/achievements",token=token)["streaks"][key]
            assert streak=={"current":0,"best":5,"unlockedAt":5,"nextGoal":None},streak
            assert call(result_event, token=viewer)["achievementBadges"].get(pid,{}).get(key,0)==5
        call(round_path+"/disband","POST",token=captain_token,expected=204)
print("PASS: car and event streaks combine, unlock at five and remain unlocked after interruption")

qualifiers = players + [player(i) for i in range(10, 17)]
deadline = datetime.now(timezone.utc) + timedelta(seconds=7)
custom=call("/event-rule-templates","POST",{
    "title":"自定义两局晋级赛","singleTable":False,"regularGames":2,"advancePerTable":4,
    "finalKind":"fixed_games","finalGames":4
},qualifiers[0],201)
assert custom["custom"] and custom["regularGames"]==2
duplicate_payload={"title":"另一个名称","singleTable":False,"regularGames":2,"advancePerTable":4,
                   "finalKind":"fixed_games","finalGames":4}
assert call("/event-rule-templates","POST",duplicate_payload,qualifiers[0],409)["message"]=="已存在该赛制 - "+custom["title"]
duplicate_payload.update(regularGames=3,finalKind="check_bo5",checkThreshold=16)
assert call("/event-rule-templates","POST",duplicate_payload,qualifiers[1],409)["message"]=="已存在该赛制 - 黄金棋坛式 · BO5 听牌"
assert all(template["id"]!=custom["id"] for template in call("/event-rule-templates", token=viewer))
assert all(template["id"]!=custom["id"] for template in call("/event-rule-templates",token=qualifiers[1]))
assert any(template["id"]==custom["id"] for template in call("/event-rule-templates",token=qualifiers[0]))
later_start = (deadline+timedelta(hours=2)).isoformat()
body.update(roundStartsAt={"2":later_start},title="十六人晋级联调", capacity=16, templateId=custom["id"], initialFen=0,
            signupClosesAt=deadline.isoformat(), startsAt=(deadline+timedelta(seconds=1)).isoformat())
call("/events","POST",body,qualifiers[1],400)
call("/events","POST",{**body,"capacity":9},qualifiers[0],400)
created = call("/events", "POST", body, qualifiers[0], 201)
path = "/events/" + created["event"]["id"]
assert datetime.fromisoformat(created["roundStartsAt"]["2"].replace("Z","+00:00")) == datetime.fromisoformat(later_start)
preview=call(path,token=viewer)["schedule"]
assert [(r["players"],r["gameLimit"],r["perTable"]) for r in preview]==[(16,2,4),(8,4,None)]
assert preview[1]["startsAt"]==created["roundStartsAt"]["2"]
body.pop("roundStartsAt")
call(path+"/round-schedule","PUT",{},qualifiers[1],403)
call(path+"/round-schedule","PUT",{"2":later_start,"3":later_start},qualifiers[0],400)
for token in qualifiers[1:]:
    assert call(path+"/registration", "POST", token=token)["status"] == "confirmed"
for attempt in range(26):
    board=call(path+"/scores", token=qualifiers[0])
    if len(board["desks"])==2 and board["desks"][0]["seats"][0]["editable"]:
        break
    time.sleep(0.5)
assert len(board["desks"])==2 and board["gameLimit"]==2
initial_rounds=call(path, token=viewer)["rounds"]
assert len(initial_rounds)==1 and not initial_rounds[0]["complete"]
assert all(seat["advanced"] is None for table in initial_rounds[0]["tables"] for seat in table["seats"])
def qualifier_token(seat):
    return qualifiers[int(seat["name"].split("#")[0][len(prefix):])]


captains = []
for desk in board["desks"]:
    table_captains = [seat for seat in desk["seats"] if seat["captain"]]
    assert len(table_captains) == 1
    captains.append(qualifier_token(table_captains[0]))

# Both clients render the same editable flag per seat. Pick ordinary players
# separately from the host and both dynamically assigned captains.
captain_index = next(index for index, token in enumerate(captains) if token != qualifiers[0])
captain_token = captains[captain_index]
desk, other_desk = board["desks"][captain_index], board["desks"][1-captain_index]
regular = [seat for seat in desk["seats"] if not seat["captain"] and qualifier_token(seat) != qualifiers[0]]
reporter, target = regular[:2]
captain_board = call(path+"/scores",token=captain_token)["desks"]
assert all(seat["editable"] for seat in captain_board[captain_index]["seats"])
assert not any(seat["editable"] for seat in captain_board[1-captain_index]["seats"])
ordinary_token = qualifier_token(reporter)
ordinary_board = call(path+"/scores",token=ordinary_token)["desks"]
assert [seat["id"] for table in ordinary_board for seat in table["seats"] if seat["editable"]] == [reporter["id"]]
report_path = path+"/scores/desks/"+desk["id"]+"/games/1/seats/"
target_path = report_path+target["id"]
call(target_path,"PUT",{"rank":1,"version":0},ordinary_token,403)
call(target_path,"PUT",{"rank":1,"version":0},captain_token,204)
call(target_path,"PUT",{"rank":2,"version":1},captain_token,204)
call(target_path,"PUT",{"rank":1,"version":0},qualifier_token(target),409)
call(target_path,"PUT",{"rank":2,"version":2},qualifier_token(target),204)
call(target_path+"?rank=2&version=1","DELETE",token=captain_token,expected=409)
assert next(seat for seat in call(path+"/scores",token=ordinary_token)["desks"][captain_index]["seats"]
            if seat["id"] == target["id"])["rank"] == 2
call(target_path+"?rank=2&version=1","DELETE",token=ordinary_token,expected=403)
other_seat = path+"/scores/desks/"+other_desk["id"]+"/games/1/seats/"+other_desk["seats"][0]["id"]
call(other_seat,"PUT",{"rank":3,"version":0},captain_token,403)
call(other_seat+"?rank=3&version=1","DELETE",token=captain_token,expected=403)
call(target_path+"?rank=2&version=2","DELETE",token=captain_token,expected=204)
call(target_path,"PUT",{"rank":1,"version":0},captain_token,409)
call(target_path,"PUT",{"rank":2,"version":3},captain_token,204)
call(target_path+"?rank=2&version=2","DELETE",token=captain_token,expected=409)
call(target_path+"?rank=2&version=4","DELETE",token=captain_token,expected=204)
# 缺失版本号的写请求不得覆盖已登记成绩。
call(target_path,"PUT",{"rank":1},captain_token,400)
call(target_path,"PUT",{"rank":1,"version":5},captain_token,204)
call(target_path,"PUT",{"rank":2,"version":5},captain_token,409)
call(target_path+"?rank=1","DELETE",token=captain_token,expected=400)
call(target_path+"?rank=1&version=6","DELETE",token=captain_token,expected=204)
call(target_path+"?rank=1&version=5","DELETE",token=captain_token,expected=409)
board=call(path+"/scores",token=qualifiers[0])
assert next(row for row in board["desks"][captain_index]["seats"] if row["id"]==target["id"])["version"]==7
call(report_path+reporter["id"],"PUT",{"rank":1,"version":0},ordinary_token,204)
call(report_path+reporter["id"]+"?rank=1&version=1","DELETE",token=ordinary_token,expected=204)
board=call(path+"/scores",token=qualifiers[0])
print("PASS: table captain can report, change and clear teammate ranks, with seat permissions scoped to the table")

for index, desk in enumerate(board["desks"]):
    for number, ranks in enumerate(([1,2,3,4,5,6,7,8],[8,7,6,5,4,3,2,1]),1):
        game=path+"/scores/desks/"+desk["id"]+"/games/"+str(number)
        if index==0 and number==1:
            def claim(seat):
                return call(game+"/seats/"+seat["id"],"PUT",{"rank":1,"version":seat["version"]},qualifier_token(seat),(204,409))

            with ThreadPoolExecutor(max_workers=2) as executor:
                outcomes = list(executor.map(claim, desk["seats"][:2]))
            assert sorted(outcomes)==[204,409]
            winner = desk["seats"][outcomes.index(204)]
            call(game+"/seats/"+winner["id"]+"?rank=1&version="+str(winner["version"]+1),"DELETE",token=qualifier_token(winner),expected=204)
        current_seats=call(path+"/scores",token=qualifiers[0])["desks"][index]["seats"]
        for rank,seat in zip(ranks,current_seats):
            call(game+"/seats/"+seat["id"],"PUT",{"rank":rank,"version":seat["version"]},qualifiers[0],204)
        if captains[1-index] != qualifiers[0]:
            call(game+"/confirm","POST",token=captains[1-index],expected=403)
        ordinary=next(seat for seat in desk["seats"] if not seat["captain"] and qualifier_token(seat) != qualifiers[0])
        call(game+"/confirm","POST",token=qualifier_token(ordinary),expected=403)
        call(game+"/confirm","POST",token=captains[index],expected=204)
        if index==0 and number==1:
            assert all(seat["advanced"] is None for seat in call(path, token=viewer)["rounds"][0]["tables"][0]["seats"])
    if index==0:
        rounds=call(path, token=viewer)["rounds"]
        assert len(rounds)==1 and not rounds[0]["complete"]
        settled, pending=rounds[0]["tables"]
        expected_at_table={desk["seats"][i]["name"] for i in [0,7,1,6]}
        assert {seat["displayName"] for seat in settled["seats"] if seat["advanced"]}==expected_at_table
        assert all(seat["advanced"] is None for seat in pending["seats"])
        history=call(path+"/scores", token=viewer)["history"]
        assert len(history)==1 and {row["name"] for row in history[0]["standings"] if row["advanced"]}==expected_at_table
final=call(path+"/scores",token=qualifiers[0])
assert final["stageNo"]==2 and len(final["desks"])==1
expected={desk["seats"][i]["name"] for desk in board["desks"] for i in [0,7,1,6]}
assert {seat["name"] for seat in final["desks"][0]["seats"]}==expected
rounds=call(path, token=viewer)["rounds"]
assert [round_["number"] for round_ in rounds]==[1,2]
assert rounds[0]["complete"] and not rounds[1]["complete"]
assert {seat["displayName"] for table in rounds[0]["tables"] for seat in table["seats"] if seat["advanced"]}==expected
assert {seat["displayName"] for table in rounds[1]["tables"] for seat in table["seats"]}==expected
history=call(path+"/scores", token=viewer)["history"]
assert len(history)==2 and all(table["stage"]==1 and table["advanceCount"]==4 for table in history)
assert {row["name"] for table in history for row in table["standings"] if row["advanced"]}==expected
assert all([row["advanced"] for row in table["standings"]]==[True]*4+[False]*4 for table in history)
desk=final["desks"][0]
assert final["waitingForRound"] and not desk["open"] and desk["canReplace"]
assert not call(path+"/refresh-version", token=viewer)["roundReady"]
assert datetime.fromisoformat(final["roundStartsAt"].replace("Z","+00:00")) == datetime.fromisoformat(later_start)
call(path+"/scores/desks/"+desk["id"]+"/games/1/seats/"+desk["seats"][0]["id"],"PUT",{"rank":1,"version":0},qualifiers[0],409)
# Match the normal points/ranks/last-game order, then use registration order for an exact cross-table tie.
candidates = [(table, row) for table in history for row in table["standings"] if not row["advanced"]]
candidates.sort(key=lambda pair: (-pair[1]["points"],
    sorted(game["rank"] for game in pair[1]["games"]), pair[1]["games"][-1]["rank"],
    int(pair[1]["name"].split("#")[0][len(prefix):])))
candidate_table, candidate = candidates[0]
candidate_table_names={row["name"] for row in candidate_table["standings"]}
absent=next(seat for seat in desk["seats"] if seat["name"] not in candidate_table_names)
next_candidate=candidate["name"]
replace_path=path+"/scores/desks/"+desk["id"]+"/seats/"+absent["id"]+"/replace"
call(replace_path,"POST",token=qualifiers[1],expected=403)
assert call(replace_path,"POST",token=qualifiers[0])["replacementName"]==next_candidate
another = next(seat for seat in desk["seats"] if seat["id"] != absent["id"])
another_path = path+"/scores/desks/"+desk["id"]+"/seats/"+another["id"]+"/replace"
assert call(another_path,"POST",token=qualifiers[0])["replacementName"]==candidates[1][1]["name"]
call(path+"/round-schedule","PUT",{},qualifiers[0],204)
assert call(path+"/refresh-version", token=viewer)["roundReady"]
assert call(path+"/scores",token=qualifiers[0])["desks"][0]["open"]
print("PASS: scheduled later round blocks reporting, allows cross-table replacement, and can be reopened by clearing")
new_final=call(path, token=viewer)["rounds"][1]["tables"][0]["seats"]
assert absent["name"] not in {seat["displayName"] for seat in new_final}
assert any(seat["displayName"]==next_candidate and seat["replacement"] for seat in new_final)
assert call(path+"/scores", token=viewer)["history"]==history
start_soon = (datetime.now(timezone.utc)+timedelta(seconds=3)).isoformat()
call(path+"/round-schedule","PUT",{"2":start_soon},qualifiers[0],204)
assert not call(path+"/refresh-version", token=viewer)["roundReady"]
for _ in range(25):
    if call(path+"/refresh-version", token=viewer)["roundReady"]:
        break
    time.sleep(.2)
assert call(path+"/refresh-version", token=viewer)["roundReady"]
open_desk=call(path+"/scores",token=qualifiers[0])["desks"][0]
assert open_desk["open"]
late_reserve=player(99)
direct_reserve=player(98)
selected=call(path+"/reserve-candidates?q="+prefix+"98%232026",token=qualifiers[0])
assert len(selected)==1 and selected[0]["gameId"]==prefix+"98#2026"
call(path+"/reserves","POST",selected[0],qualifiers[0],204)
assert call(path,token=direct_reserve)["myRegistration"]=="waitlisted"
call(path+"/reserve-invitations","POST",{"gameId":prefix+"99#2026"},qualifiers[0],204)
call(path+"/reserve-invitations/mine","PUT",{"accept":True},late_reserve,204)
for _, expected_candidate in candidates[2:]:
    seat=call(path+"/scores",token=qualifiers[0])["desks"][0]["seats"][0]
    replace=path+"/scores/desks/"+open_desk["id"]+"/seats/"+seat["id"]+"/replace"
    assert call(replace,"POST",token=qualifiers[0])["replacementName"]==expected_candidate["name"]
seat=call(path+"/scores",token=qualifiers[0])["desks"][0]["seats"][0]
replace=path+"/scores/desks/"+open_desk["id"]+"/seats/"+seat["id"]+"/replace"
assert call(replace,"POST",token=qualifiers[0])["replacementName"]==prefix+"98#2026"
assert call(path,token=direct_reserve)["myRegistration"]=="confirmed"
seat=call(path+"/scores",token=qualifiers[0])["desks"][0]["seats"][0]
replace=path+"/scores/desks/"+open_desk["id"]+"/seats/"+seat["id"]+"/replace"
assert call(replace,"POST",token=qualifiers[0])["replacementName"]==prefix+"99#2026"
assert call(path,token=late_reserve)["myRegistration"]=="confirmed"
open_desk=call(path+"/scores",token=qualifiers[0])["desks"][0]
print("PASS: later rounds exhaust ranked eliminated players before direct and accepted reserves in order")
call(path+"/scores/desks/"+open_desk["id"]+"/games/1/seats/"+open_desk["seats"][0]["id"],
    "PUT",{"rank":1,"version":0},qualifiers[0],204)
call(path+"/round-schedule","PUT",{},qualifiers[0],409)
print("PASS: report controls open at configured time and a started round cannot be rescheduled")
print("PASS: promoted player replacement by cross-table points and existing tie-break order, with preserved history")
print("PASS: two-table qualifiers, tie-break ranking, public confirmed game history and automatic next-stage draw")

deadline = datetime.now(timezone.utc) + timedelta(seconds=4)
body.update(title="取消与退款联调", capacity=8, templateId=1, initialFen=30000,
            signupClosesAt=deadline.isoformat(), startsAt=(deadline+timedelta(hours=1)).isoformat())
path="/events/"+call("/events","POST",body,players[0],201)["event"]["id"]
call(path+"/registration","POST",token=players[1])
call(path+"/sponsors","POST",{"requestKey":"paid","amountFen":10000},players[1],204)
call(path+"/sponsors","POST",{"requestKey":"waiting","amountFen":20000},players[2],204)
paid,pending=[row for row in call(path+"/sponsors",token=players[0]) if row["kind"]=="additional"]
paid_path=path+"/sponsors/"+paid["id"]
call(paid_path+"/confirm","POST",token=players[0],expected=204)
call(paid_path+"/refund","POST",{},players[0],409)
cancel={"reason":"组织方无法到场"}
call(path+"/cancel","POST",cancel,players[1],403)
call(path+"/cancel","POST",cancel,players[0],204)
call(path+"/cancel","POST",cancel,players[0],204)
detail=call(path, token=viewer)
assert detail["event"]["status"]=="cancelled" and detail["event"]["confirmed"]==1
assert all(event["id"]!=detail["event"]["id"] for event in call("/events", token=viewer))
assert detail["cancellationReason"]==cancel["reason"] and detail["event"]["poolFen"]==40000
call(path+"/registration","POST",token=players[2],expected=409)
call(path+"/sponsors/"+pending["id"]+"/confirm","POST",token=players[0],expected=409)
call(paid_path+"/refund","POST",{},players[1],403)
call(paid_path+"/refund","POST",{"note":"线下全额退回"},players[0],204)
call(paid_path+"/refund","POST",{},players[0],204)
assert call(path, token=viewer)["event"]["poolFen"]==30000
assert any(row["status"]=="refunded" for row in call(path+"/sponsors", token=viewer))
time.sleep(max(0,(deadline-datetime.now(timezone.utc)).total_seconds())+0.8)
assert call(path, token=viewer)["event"]["status"]=="cancelled" and call(path, token=viewer)["tables"]==[]
print("PASS: cancellation disables draw and sponsorship writes, refunds are authorized and idempotent")

if os.getenv("MYSQL_TEST_SOCKET"):
    import subprocess
    regular=players[2]
    admin=players[0]
    admin_id=int(call("/me",token=admin)["id"])
    subprocess.run([os.environ["MYSQL_TEST_CLIENT"],"--no-defaults","--socket="+os.environ["MYSQL_TEST_SOCKET"],
                    "-uroot","jiuguan","-e",f"UPDATE app_users SET is_platform_admin=1 WHERE id={admin_id}"],check=True)
    assert call("/me",token=admin)["platformAdmin"] is True
    call("/admin/cases",token=regular,expected=403)
    call(result_event+"/appeals","POST",{"description":"我是未参赛的主办方"},admin,403)
    entry=call(result_event+"/appeals","POST",{"description":"请核对第 2 局名次。"},regular,201)
    call(result_event+"/appeals","POST",{"description":"重复提交"},regular,409)
    car=call("/cars", token=viewer)[0]["id"] if call("/cars", token=viewer) else None
    if not car:
        car=call("/cars","POST",{"title":"测试举报的车队","startsAt":datetime.now(timezone.utc).isoformat(),"capacity":4},admin,201)["car"]["id"]
    report=call("/cars/"+car+"/reports","POST",{"description":"请核查这条邀约。"},regular,201)
    assert all(row["id"] not in [entry["id"],report["id"]] for row in call("/me/cases",token=players[3]))
    path="/admin/cases/"+entry["id"]
    call(path,"PUT",{"status":"investigating"},regular,403)
    call(path,"PUT",{"status":"investigating"},admin,204)
    queue=call("/admin/cases?status=investigating&kind=result_appeal",token=admin)
    assert len(queue)==1 and queue[0]["id"]==entry["id"]
    call(path,"PUT",{"status":"resolved"},admin,400)
    call(path,"PUT",{"status":"resolved","resolution":"已核对本局记录。"},admin,204)
    personal=call("/me/cases",token=regular)
    assert any(row["id"]==entry["id"] and row["resolution"]=="已核对本局记录。" for row in personal)
    call(path,"PUT",{"status":"dismissed","resolution":"改变处理结果"},admin,409)
    print("PASS: participant appeal, content reporting, authorization, filtering, case resolution and privacy")

deadline = datetime.now(timezone.utc) + timedelta(seconds=5)
body.update(title="开赛缺席候补联调",capacity=8,templateId=1,initialFen=0,
            signupClosesAt=deadline.isoformat(),startsAt=(deadline+timedelta(seconds=1)).isoformat())
path="/events/"+call("/events","POST",body,players[0],201)["event"]["id"]
invite_path=path+"/reserve-invitations"
invite={"gameId":prefix+"9#2026"}
assert not call(path, token=viewer)["reserveInvitationsOpen"]
call(invite_path,"POST",invite,players[0],409)
for token in players[1:9]:
    call(path+"/registration","POST",token=token)
for attempt in range(30):
    board=call(path+"/scores",token=players[0])
    if board["desks"] and board["desks"][0]["canReplace"] and board["desks"][0]["open"]:
        break
    time.sleep(0.5)
assert call(path, token=viewer)["reserveInvitationsOpen"]
call(invite_path,"POST",invite,players[1],403)
call(invite_path,"POST",invite,players[0],204)
call(invite_path,"POST",invite,players[0],204)
received=[row for row in call("/events/reserve-invitations/mine",token=players[9])
          if row["eventId"]==path.split("/")[-1]]
assert len(received)==1 and received[0]["available"] and received[0]["status"]=="pending"
call(invite_path+"/mine","PUT",{"accept":True},players[9],204)
call(invite_path+"/mine","PUT",{"accept":True},players[9],204)
assert call(path,token=players[9])["myRegistration"]=="waitlisted"
desk=board["desks"][0]
assert desk["canReplace"]
seats=desk["seats"]
replacement_path=path+"/scores/desks/"+desk["id"]+"/seats/"
call(replacement_path+seats[0]["id"]+"/replace","POST",token=players[1],expected=403)
replaced=call(replacement_path+seats[0]["id"]+"/replace","POST",token=players[0])
assert replaced["withdrawnName"]==seats[0]["name"] and replaced["replacementName"]==prefix+"9#2026"
call(replacement_path+seats[0]["id"]+"/replace","POST",token=players[0],expected=409)
call(replacement_path+seats[1]["id"]+"/replace","POST",token=players[0],expected=409)
detail=call(path,token=players[9])
assert detail["myRegistration"]=="confirmed" and detail["event"]["confirmed"]==8
assert detail["tables"][0]["seats"][0]["displayName"]==prefix+"9#2026"
assert any((row["displayName"],row["status"])==(seats[0]["name"],"removed") for row in detail["registrants"])
assert not detail["withdrawal"]["allowed"] and "候补" in detail["withdrawal"]["message"]
candidate_desk=call(path+"/scores",token=players[9])["desks"][0]
candidate=next(seat for seat in candidate_desk["seats"] if seat["mine"])
assert candidate["editable"]
call(path+"/scores/desks/"+desk["id"]+"/games/1/seats/"+candidate["id"],"PUT",{"rank":1,"version":0},players[9],204)
policy=call(path,token=players[9])["withdrawal"]
assert not policy["allowed"] and "已开始报分" in policy["message"]
assert not call(path+"/scores",token=players[0])["desks"][0]["canReplace"]
call(replacement_path+seats[1]["id"]+"/replace","POST",token=players[0],expected=409)
print("PASS: organizer-only replacement, preserved seat, public abstention, no-waitlist rollback, reporting cutoff")

def play_check_final(threshold, games):
    rule=call("/event-rule-templates","POST",{
        "title":"听牌决赛联调","singleTable":True,"finalKind":"check_bo5","checkThreshold":threshold
    },players[0],201)
    assert rule["finalGames"]==5 and rule["checkThreshold"]==threshold
    cutoff=datetime.now(timezone.utc)+timedelta(seconds=4)
    event=call("/events","POST",{**body,"title":"BO5 听牌决赛","capacity":8,"templateId":rule["id"],
        "signupClosesAt":cutoff.isoformat(),"startsAt":(cutoff+timedelta(seconds=1)).isoformat()},players[0],201)
    path="/events/"+event["event"]["id"]
    for token in players[1:9]:
        call(path+"/registration","POST",token=token)
    for _ in range(30):
        board=call(path+"/scores",token=players[0])
        if board["desks"] and board["desks"][0]["open"]:
            break
        time.sleep(0.5)
    desk=board["desks"][0]
    seats=desk["seats"]
    assert board["checkThreshold"]==threshold and board["gameLimit"]==5
    for number,ranks in enumerate(games,1):
        game=path+"/scores/desks/"+desk["id"]+"/games/"+str(number)
        for seat,rank in zip(seats,ranks):
            call(game+"/seats/"+seat["id"],"PUT",{"rank":rank,"version":0},players[0],204)
        call(game+"/confirm","POST",token=players[0],expected=204)
        board=call(path+"/scores",token=players[0])
        if number<len(games):
            assert not board["results"]
            assert board["desks"][0]["seats"][0]["onCheck"] == (sum(9 if g[0]==1 else 9-g[0] for g in games[:number])>=threshold)
    assert board["results"][0]["name"]==seats[0]["name"]
    assert board["history"][0]["standings"][0]["name"]==seats[0]["name"]
    assert call(path, token=viewer)["event"]["status"]=="results_public"
    return board

early=play_check_final(16,[[3,1,2,4,5,6,7,8],[3,2,1,4,5,6,7,8],
                          [3,2,4,1,5,6,7,8],[1,2,3,4,5,6,7,8]])
assert early["results"][0]["points"]==27 and early["results"][1]["points"]==30
fallback=play_check_final(100,[[1,2,3,4,5,6,7,8]]*5)
assert fallback["results"][0]["points"]==45
print("PASS: BO5 check status, early champion over points leader, and five-game points fallback")

def team_event(title, template, deadline, **options):
    data = {"title":title,"capacity":8,"templateId":template,"instructions":"团队测试",
            "signupClosesAt":deadline.isoformat(),
            "startsAt":(deadline+timedelta(seconds=1)).isoformat(),**options}
    return "/events/"+call("/events","POST",data,players[0],201)["event"]["id"]

team_template={"title":"双人随机模板","singleTable":True,"finalKind":"fixed_games","finalGames":3,
               "teamMode":"random","teamSize":2}
call("/event-rule-templates","POST",{**team_template,"teamSize":3},players[0],400)
random_rule=call("/event-rule-templates","POST",team_template,players[0],201)
free_rule=call("/event-rule-templates","POST",{**team_template,"title":"双人自由模板","teamMode":"free"},players[0],201)
four_rule=call("/event-rule-templates","POST",{**team_template,"title":"四人随机模板","teamSize":4},players[0],201)
duplicate=call("/event-rule-templates","POST",{**team_template,"title":"另一个随机模板"},players[0],409)
assert duplicate["message"]=="已存在该赛制 - 双人随机模板"
assert random_rule["teamMode"]=="random" and random_rule["teamSize"]==2
assert four_rule["teamSize"]==4 and free_rule["teamMode"]=="free"
together_rule=call("/event-rule-templates","POST",{**team_template,"title":"同桌双人晋级模板","teamSize":2,"teammatesTogether":True,
                "singleTable":False,"regularGames":1,"advancePerTable":4},players[0],201)
split_rule=call("/event-rule-templates","POST",{**team_template,"title":"可分桌双人晋级模板","teammatesTogether":False,
                "singleTable":False,"regularGames":1,"advancePerTable":4},players[0],201)
now=datetime.now(timezone.utc)
deadline=now+timedelta(seconds=9)
starts_signup=now+timedelta(seconds=3)
bad={"title":"错误分队","capacity":18,"templateId":together_rule["id"],"instructions":"团队测试",
     "signupClosesAt":deadline.isoformat(),"startsAt":(deadline+timedelta(seconds=1)).isoformat()}
call("/events","POST",bad,players[0],400)
call("/events","POST",{**bad,"capacity":8,"templateId":random_rule["id"],"signupOpensAt":deadline.isoformat()},players[0],400)
random_path=team_event("随机战队赛",random_rule["id"],deadline,signupOpensAt=starts_signup.isoformat())
free_path=team_event("自由战队赛",free_rule["id"],deadline)
partial_path=team_event("未满战队赛",free_rule["id"],deadline)
assert call(random_path, token=viewer)["event"]["teamMode"]=="random" and call(random_path, token=viewer)["event"]["teamSize"]==2
assert call(free_path, token=viewer)["event"]["teamMode"]=="free" and call(free_path, token=viewer)["event"]["teamSize"]==2
assert call(random_path+"/registration","POST",token=players[0],expected=409)["message"]=="报名尚未开始"
call(free_path+"/registration","POST",token=players[0],expected=409)
for index in range(0,8,2):
    name="自由战队"+str(index//2+1)
    call(free_path+"/registration","POST",{"teamName":name},players[index])
    team=next(team for team in call(free_path, token=viewer)["teams"] if team["name"]==name)
    call(free_path+"/registration","POST",{"teamId":team["id"]},players[index+1])
    call(free_path+"/registration","POST",{"teamId":team["id"]},players[9],409)
assert call(free_path+"/registration","POST",token=players[9])["status"]=="waitlisted"
free_detail=call(free_path,token=players[9])
assert free_detail["event"]["waiting"]==1 and all(len(t["members"])==2 for t in free_detail["teams"])
call(free_path+"/registration","DELETE",token=players[9],expected=204)
call(partial_path+"/registration","POST",{"teamName":"缺一位"},players[0])
time.sleep(max(0,(starts_signup-datetime.now(timezone.utc)).total_seconds())+.1)
for token in players[:9]:
    call(random_path+"/registration","POST",token=token)
assert call(random_path, token=viewer)["teams"]==[]
for _ in range(60):
    if call(random_path, token=viewer)["event"]["status"]=="drawn" and call(partial_path, token=viewer)["event"]["status"]=="draw_blocked":
        break
    time.sleep(.25)
for team_path in (random_path,free_path):
    detail=call(team_path, token=viewer)
    assert detail["event"]["status"]=="drawn"
    assert sorted(len(team["members"]) for team in detail["teams"])==[2,2,2,2]
    assert len({member for team in detail["teams"] for member in team["members"]})==8
assert "未满员" in call(partial_path, token=viewer)["drawIssue"]
print("PASS: team template inheritance and deduplication, scheduled signup, free signup, random assignment and incomplete-team blocking")

for _ in range(60):
    team_board=call(random_path+"/scores",token=players[0])
    if team_board["desks"] and team_board["desks"][0]["open"]:
        break
    time.sleep(.25)
assert team_board["desks"] and team_board["desks"][0]["open"], team_board
team_final=team_board["desks"][0]
for number in range(1,4):
    game=f"{random_path}/scores/desks/{team_final['id']}/games/{number}"
    for rank,seat in enumerate(team_final["seats"],1):
        call(game+"/seats/"+seat["id"],"PUT",{"rank":rank,"version":0},players[0],204)
    call(game+"/confirm","POST",token=players[0],expected=204)
team_result=call(random_path, token=viewer)
team_champion=team_result["event"]["championTeam"]
winning_team=next(team for team in team_result["teams"] if team_result["event"]["champion"] in team["members"])
assert team_champion=={"name":winning_team["name"],"members":sorted(winning_team["members"])}
assert len(team_champion["members"])==2
assert next(event for event in call("/events", token=viewer) if event["id"]==team_result["event"]["id"])["championTeam"]==team_champion
assert call(result_event, token=viewer)["event"]["championTeam"] is None
print("PASS: full champion roster in team event detail and lobby, solo champion preserved")

more_players=players+[player(i) for i in range(100,106)]
deadline=datetime.now(timezone.utc)+timedelta(seconds=6)
together_path=team_event("同桌晋级测试",together_rule["id"],deadline,capacity=16)
for token in more_players:
    call(together_path+"/registration","POST",token=token)
for _ in range(60):
    first_round=call(together_path, token=viewer)
    board=call(together_path+"/scores",token=players[0])
    if board["desks"] and board["desks"][0]["open"]: break
    time.sleep(.25)
team_by_member={member:team["name"] for team in first_round["teams"] for member in team["members"]}
for desk in first_round["tables"]:
    assert sorted(Counter(team_by_member[s["displayName"]] for s in desk["seats"]).values())==[2]*4
for index, desk in enumerate(board["desks"]):
    game=together_path+"/scores/desks/"+desk["id"]+"/games/1"
    for rank,seat in zip([1,8,2,7,3,6,4,5],desk["seats"]):
        call(game+"/seats/"+seat["id"],"PUT",{"rank":rank,"version":0},players[0],204)
    call(game+"/confirm","POST",token=players[0],expected=204)
    if index==0:
        rounds=call(together_path, token=viewer)["rounds"]
        assert len(rounds)==1 and not rounds[0]["complete"]
        assert all(seat["advanced"] is None for table in rounds[0]["tables"] for seat in table["seats"])
result=call(together_path, token=viewer)
assert result["tables"]==result["rounds"][1]["tables"] and len(result["tables"])==1
qualified={team["name"] for team in result["teamStandings"] if team["advanced"]}
assert len(qualified)==4
assert result["teamStandings"][:4] and all(team["advanced"] for team in result["teamStandings"][:4])
next_seats=[seat["displayName"] for table in result["rounds"][1]["tables"] for seat in table["seats"]]
assert set(next_seats)=={name for name,team in team_by_member.items() if team in qualified}
assert not call(together_path,token=players[0])["canAddReserve"]
call(together_path+"/reserve-candidates?q="+prefix,token=players[0],expected=409)
call(together_path+"/reserves","POST",selected[0],players[0],409)
print("PASS: same-team seating and whole-team advancement by aggregate score")

assert together_rule["advanceByTeamScore"] is True
individual_rule_data={**team_template,"title":"同桌个人积分晋级模板","teammatesTogether":True,
                      "singleTable":False,"regularGames":1,"advancePerTable":4,"advanceByTeamScore":False}
individual_rule=call("/event-rule-templates","POST",individual_rule_data,players[0],201)
assert individual_rule["advanceByTeamScore"] is False
call("/event-rule-templates","POST",{**individual_rule_data,"title":"重复个人晋级模板"},players[0],409)
deadline=datetime.now(timezone.utc)+timedelta(minutes=5)
personal_path="/events/"+call("/events","POST",{
    "title":"团队报名个人晋级测试","capacity":16,"templateId":individual_rule["id"],
    "instructions":"测试按桌个人晋级","signupClosesAt":deadline.isoformat()
},players[0],201)["event"]["id"]
for token in more_players:
    call(personal_path+"/registration","POST",token=token)
for _ in range(60):
    board=call(personal_path+"/scores",token=players[0])
    if len(board["desks"])==2 and board["desks"][0]["open"]: break
    time.sleep(.25)
assert len(board["desks"])==2
ranks=[1,8,2,7,3,6,4,5]
expected=set()
for index,desk in enumerate(board["desks"]):
    game=personal_path+"/scores/desks/"+desk["id"]+"/games/1"
    desk_winners={seat["name"] for rank,seat in zip(ranks,desk["seats"]) if rank<=4}
    expected.update(desk_winners)
    for rank,seat in zip(ranks,desk["seats"]):
        call(game+"/seats/"+seat["id"],"PUT",{"rank":rank,"version":0},players[0],204)
    call(game+"/confirm","POST",token=players[0],expected=204)
    if index==0:
        rounds=call(personal_path, token=viewer)["rounds"]
        assert len(rounds)==1
        assert {seat["displayName"] for seat in rounds[0]["tables"][0]["seats"] if seat["advanced"]}==desk_winners
detail=call(personal_path, token=viewer)
assert detail["event"]["advanceByTeamScore"] is False and detail["teamStandings"]==[]
assert {seat["displayName"] for table in detail["rounds"][1]["tables"] for seat in table["seats"]}==expected
print("PASS: team registration with individual table advancement and early qualifier marks")


deadline=datetime.now(timezone.utc)+timedelta(minutes=5)
instant_data={"title":"满员即开","capacity":8,"templateId":1,"instructions":"测试满员开赛",
              "signupClosesAt":deadline.isoformat()}
instant=call("/events","POST",instant_data,players[0],201)["event"]
assert instant["instantEvent"] and instant["signupOpensAt"] is None
instant_path="/events/"+instant["id"]
for token in players[:7]:
    call(instant_path+"/registration","POST",token=token)
assert call(instant_path, token=viewer)["event"]["status"]=="registration_open"
call(instant_path+"/registration","POST",token=players[7])
call(instant_path+"/registration","POST",token=players[8],expected=409)
for _ in range(40):
    board=call(instant_path+"/scores",token=players[0])
    if board["desks"] and board["desks"][0]["open"]: break
    time.sleep(.25)
assert board["desks"] and board["desks"][0]["open"]
assert call(instant_path, token=viewer)["event"]["confirmed"]==8
future_open=(datetime.now(timezone.utc)+timedelta(minutes=1)).isoformat()
scheduled=call("/events","POST",{**instant_data,"signupOpensAt":future_open},players[0],201)["event"]
assert scheduled["instantEvent"] and scheduled["signupOpensAt"]
assert call("/events/"+scheduled["id"]+"/registration","POST",token=players[0],expected=409)["message"]=="报名尚未开始"
print("PASS: blank kickoff starts at capacity, immediate or scheduled signup respected")

deadline=datetime.now(timezone.utc)+timedelta(seconds=5)
prestart=call("/events","POST",{"title":"开赛前移除测试","capacity":8,"templateId":1,"instructions":"赛前操作",
    "signupClosesAt":deadline.isoformat(),"startsAt":(deadline+timedelta(seconds=40)).isoformat()},players[0],201)["event"]
pre_path="/events/"+prestart["id"]
for token in players[1:]:
    call(pre_path+"/registration","POST",token=token)
for _ in range(40):
    board=call(pre_path+"/scores",token=players[0])
    if board["desks"]: break
    time.sleep(.25)
desk=board["desks"][0]
assert desk["canReplace"] and not desk["open"]
desk_path=pre_path+"/scores/desks/"+desk["id"]
first,second=desk["seats"][:2]
call(desk_path+"/seats/"+first["id"]+"/replace","POST",token=players[1],expected=403)
call(desk_path+"/games/1/seats/"+first["id"],"PUT",{"rank":1,"version":0},players[0],409)
tokens_by_name={call("/me",token=token)["gameId"]:token for token in players[1:]}
first_token=tokens_by_name[first["name"]]
call(pre_path+"/registration","DELETE",token=first_token,expected=204)
assert call(pre_path,token=first_token)["myRegistration"]=="removed"
replaced=call(pre_path, token=viewer)["tables"][0]["seats"]
assert next(seat for seat in replaced if seat["number"]==1)["displayName"]!=first["name"]
assert call(desk_path+"/seats/"+second["id"]+"/replace","POST",token=players[0])["replacementName"] is None
detail=call(pre_path, token=viewer)
assert detail["event"]["status"]=="drawn" and detail["event"]["confirmed"]==7
assert len(detail["tables"][0]["seats"])==7
assert sum(row["status"]=="removed" for row in detail["registrants"])==2
print("PASS: pre-start organizer removal with and without a waitlist")

# 同桌模板不能被自由选桌或每桌限一人覆盖。可分桌模板仍支持两个模式。
deadline = datetime.now(timezone.utc)+timedelta(seconds=8)
configured = {"title":"配桌联调", "capacity":16, "templateId":together_rule["id"],
              "instructions":"团队分桌联调", "signupClosesAt":deadline.isoformat(),
              "startsAt":(deadline+timedelta(seconds=1)).isoformat(), "firstRoundTeamLimit":1}
call("/events","POST",{**configured,"seatingMode":"free","templateId":custom["id"]},players[0],400)
call("/events","POST",{**configured,"seatingMode":"random"},players[0],400)
call("/events","POST",{**configured,"seatingMode":"free","firstRoundTeamLimit":2},players[0],400)
random_seats = team_event("团队随机分桌",split_rule["id"],deadline,capacity=16,
                          seatingMode="random",firstRoundTeamLimit=1)
free_seats = team_event("团队自由选桌",split_rule["id"],deadline,capacity=16,
                        seatingMode="free",firstRoundTeamLimit=1)
for token in more_players:
    for event_path in (random_seats, free_seats):
        assert call(event_path+"/registration","POST",token=token)["status"] == "confirmed"
free_backup = player(122)
assert call(free_seats+"/registration","POST",token=free_backup)["status"]=="waitlisted"
for _ in range(65):
    manual = call(free_seats, token=viewer)
    random_draw = call(random_seats, token=viewer)
    if manual["seating"]["tables"] and random_draw["tables"]:
        break
    time.sleep(.2)
assert random_draw["event"]["advanceByTeamScore"] and manual["event"]["advanceByTeamScore"]
assert all(len({seat["teamName"] for seat in table["seats"]}) == 8 for table in random_draw["tables"])
assert call(free_seats,token=more_players[0])["withdrawal"]["allowed"]
assert len(manual["seating"]["tables"]) == 2 and not any(table["occupied"] for table in manual["seating"]["tables"])
assert not any(desk["open"] for desk in call(free_seats+"/scores",token=players[0])["desks"])
by_name = {prefix+str(index)+"#2026": token for index, token in zip([*range(10), *range(100,106)], more_players)}
pick = free_seats+"/rounds/1/table/"
fill = free_seats+"/rounds/1/fill-seats"
team_players = [by_name[name] for name in manual["teams"][0]["members"]]
registry_outsider = player(111)
call(pick+"1","PUT",token=registry_outsider,expected=403)
call(fill,"POST",token=registry_outsider,expected=403)
absent = next(t for t in more_players if t not in team_players and t!=players[0])
call(free_seats+"/registration","DELETE",token=absent,expected=204)
assert call(free_seats,token=free_backup)["myRegistration"]=="confirmed"
call(pick+"1","PUT",token=absent,expected=403)
with ThreadPoolExecutor(max_workers=2) as executor:
    seat_outcomes = list(executor.map(lambda token:call(pick+"1","PUT",token=token,expected=(204,409)),team_players))
assert sorted(seat_outcomes) == [204,409]
winner_token = team_players[seat_outcomes.index(204)]
other_token = team_players[seat_outcomes.index(409)]
assert call(free_seats,token=winner_token)["seating"]["myTable"]==1
call(pick+"2","PUT",token=winner_token,expected=204)
assert call(free_seats,token=winner_token)["seating"]["myTable"]==2
call(pick+"2","PUT",token=other_token,expected=409)
call(pick+"1","PUT",token=other_token,expected=204)
call(fill,"POST",token=players[0],expected=204)
manual = call(free_seats,token=other_token)
assert manual["seating"]["myTable"]==1
assert all(table["occupied"] == table["capacity"] == 8 for table in manual["seating"]["tables"])
assert all(len({seat["teamName"] for seat in table["seats"]})==8 for table in manual["tables"])
for _ in range(30):
    board=call(free_seats+"/scores",token=players[0])
    if all(desk["open"] for desk in board["desks"]):
        break
    time.sleep(.2)
for desk in board["desks"]:
    game=free_seats+"/scores/desks/"+desk["id"]+"/games/1"
    for rank,seat in enumerate(desk["seats"],1):
        call(game+"/seats/"+seat["id"],"PUT",{"rank":rank,"version":0},players[0],204)
    call(pick+"1","PUT",token=winner_token,expected=409)
    call(game+"/confirm","POST",token=players[0],expected=204)
next_round = call(free_seats, token=viewer)
assert next_round["tables"]==[] and len(next_round["rounds"][0]["tables"])==2
assert next_round["seating"]["stage"]==2 and next_round["seating"]["tables"]==[{"number":1,"capacity":8,"occupied":0}]
call(free_seats+"/rounds/2/fill-seats","POST",token=players[0],expected=204)
final_board = call(free_seats+"/scores",token=players[0])
final_desk = final_board["desks"][0]
by_team = {}
for seat in final_desk["seats"]:
    by_team.setdefault(seat["teamName"],[]).append(seat)
teams = list(by_team)
for number in range(1,4):
    game=free_seats+"/scores/desks/"+final_desk["id"]+"/games/"+str(number)
    for seats, ranks in zip(by_team.values(), ([1,8],[2,3],[4,5],[6,7])):
        for seat, rank in zip(seats,ranks):
            call(game+"/seats/"+seat["id"],"PUT",{"rank":rank,"version":0},players[0],204)
    call(game+"/confirm","POST",token=players[0],expected=204)
result=call(free_seats, token=viewer)
assert result["event"]["championTeam"]["name"]==teams[1]
assert (result["teamStandings"][0]["points"],result["teamStandings"][0]["name"]) == (3*((9-2)+(9-3)),teams[1]),result["teamStandings"]
print("PASS: constrained random seating, concurrent free selection, seat fill and champion by team total")
