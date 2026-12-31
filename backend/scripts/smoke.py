"""Exercise the car workflow against a disposable backend/database."""
import json
import os
import subprocess
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from action_snapshot import action_path

base = os.environ.get("JIUGUAN_API", "http://127.0.0.1:8080/api/v1")
prefix = uuid.uuid4().hex[:9]
password = "local-smoke-password"


def mysql_command(statement):
    """Build a mysql client call for the out-of-band writes this script needs.

    Prefers a TCP connection when JIUGUAN_TEST_MYSQL_HOST is set, so CI can drive
    the automatic-confirmation branch against its MySQL service; otherwise falls
    back to the local root socket.
    """
    client = os.environ.get("JIUGUAN_TEST_MYSQL", "mysql")
    database = os.environ.get("JIUGUAN_TEST_DB_NAME", "jiuguan")
    host = os.environ.get("JIUGUAN_TEST_MYSQL_HOST")
    if host:
        command = [client, "--no-defaults", "-h", host,
                   "-P", os.environ.get("JIUGUAN_TEST_MYSQL_PORT", "3306"),
                   "-u", os.environ.get("JIUGUAN_TEST_MYSQL_USER", "root")]
        password = os.environ.get("JIUGUAN_TEST_MYSQL_PASSWORD", "")
        if password:
            command.append("-p" + password)
    else:
        command = [client, "--no-defaults", "--socket=" + os.environ["JIUGUAN_TEST_SOCKET"], "-uroot"]
    return command + [database, "-e", statement]


def call(path, method="GET", body=None, token=None, expected=200):
    path = action_path(path, method, lambda url: call(url, token=token))
    if path.endswith("/recruitment") and method=="PUT" and "carVersion" not in body:
        snapshot = call(path.split("/recruitment")[0], token=token)
        body = {**body,"roundId":snapshot["currentRound"]["id"],"carVersion":snapshot["carVersion"]}

    if method=="DELETE" and "/members/" in path and "carVersion=" not in path:
        car, target = path.split("/members/")
        detail = call(car,token=token)
        mid = next((m["membershipId"] for m in detail["members"] if m["id"]==target),"0")
        path += ("&" if "?" in path else "?membershipId="+mid+"&")+f'roundId={detail["currentRound"]["id"]}&carVersion={detail["carVersion"]}'
    # The usual workflow reads the current scorecard before editing. Tests for
    # delayed writes supply the captured version explicitly.
    if path.startswith("/cars/") and "/rounds/" in path and "/players/" in path:
        seat, _, query = path.partition("?")
        car_path = seat.split("/rounds/", 1)[0]
        player = seat.rsplit("/", 1)[1]
        if (method == "PUT" and "version" not in body) or (method == "DELETE" and "version=" not in query):
            scores = call(car_path, token=token)["scores"]
            version = next((score["version"] for score in scores if score["playerId"] == player), 0)
            if method == "PUT":
                body = {**body, "version": version}
            else:
                path += f"&version={version}"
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
        raw = response.read()
        assert response.code == expected, (path, response.code, raw.decode())
        return json.loads(raw) if raw else None


def player(suffix):
    username = prefix + suffix
    data = {"username": username, "password": password}
    profile = call("/auth/register", "POST", {**data, "gameId": username + "#1234"}, expected=201)
    assert profile["gameId"] == profile["displayName"] == username + "#1234"
    token = call("/auth/login", "POST", data)["token"]
    return profile["id"], token


captain, captain_token = player("captain")
# 只读旁观者：接口现在一律要求登录，原先的匿名读取改用这个账号。
# 它不参与任何车队和赛事，看到的内容与原来的匿名视角一致。
viewer, viewer_token = player("viewer")
assert call("/me", token=viewer_token)["canCreateCar"] is True
subprocess.run(mysql_command(f"UPDATE app_users SET can_create_car=FALSE WHERE id={int(viewer)}"), check=True)
assert call("/me", token=viewer_token)["canCreateCar"] is False
assert call("/me/game-id", "PUT", {"gameId": prefix+"visitor#4321"}, viewer_token)["canCreateCar"] is False
call("/cars", token=viewer_token)
call("/events", token=viewer_token)
for attempt in [{}, {"title": "手动发车", "capacity": 8}]:
    assert call("/cars", "POST", attempt, viewer_token, 403)["message"] == "当前账号没有发车权限"
assert call("/cars/mine/active", token=viewer_token) == []
assert call("/me", token=captain_token)["canCreateCar"] is True
print("PASS: 发车权限绑定账号，改名不绕过，受限账号仍可浏览，其他账号不受影响")
candidate1 = player("first")
candidate2 = player("second")
assert call("/me/game-id","PUT",{"gameId":prefix+"second#1234"},captain_token,409)["message"]=="该战网 ID 已被登记注册"
assert call("/me",token=captain_token)["gameId"]==prefix+"captain#1234"
# 统一登录校验：除登录类接口外，/api/v1 下任何接口都不接受匿名请求。
for anonymous in ["/cars", "/events", "/leaderboards", "/leaderboards/standings?mode=casual",
                  "/prize-pool", "/seasons", "/event-rule-templates", "/me"]:
    call(anonymous, expected=401)
call("/cars/1/refresh-version", expected=401)
call("/events/1/scores", expected=401)
for invalid in ["麦芽", "麦芽#abc", "麦 芽#2026", "#2026", "麦芽＃2026"]:
    call("/auth/register", "POST", {"username": prefix + "invalid", "gameId": invalid, "password": password}, expected=400)
templates=call("/event-rule-templates", token=viewer_token)
bo5=next(rule for rule in templates if rule["code"]=="golden_check_bo5")
assert not bo5["custom"] and bo5["finalKind"]=="check_bo5" and bo5["finalGames"]==5 and bo5["checkThreshold"]==16
assert bo5["regularGames"]==3 and bo5["advancePerTable"]==4
create = {"title": prefix, "startsAt": "2027-01-01T12:00:00Z"}
call("/cars", "POST", create, expected=401)
# 在一次性测试库中覆盖超过 Long 缓存范围的局次，包括线上曾失败的 185。
subprocess.run(mysql_command("ALTER TABLE car_rounds AUTO_INCREMENT=185"), check=True)
car = call("/cars", "POST", create, captain_token, expected=201)
assert int(car["currentRound"]["id"]) >= 185
path = "/cars/" + car["car"]["id"]
first = path + "/rounds/" + car["currentRound"]["id"]


def compete(candidate):
    request = Request(base + path + "/join", method="POST",
                      headers={"Authorization": "Bearer " + candidate[1]})
    try:
        with urlopen(request, timeout=10) as response:
            return response.code, candidate
    except HTTPError as error:
        return error.code, candidate


assert not car["scoringEnabled"]
call(first+"/players/"+captain,"PUT",{"rank":1},captain_token,expected=409)
extras=[player("extra"+str(i)) for i in range(6)]
for _, token in extras:
    call(path+"/join","POST",token=token,expected=204)

with ThreadPoolExecutor(max_workers=2) as pool:
    results = sorted(pool.map(compete, [candidate1, candidate2]))
assert [status for status, _ in results] == [204, 409], results
member, member_token = results[0][1]
outsider, outsider_token = results[1][1]
assert not call(path,token=captain_token)["scoringEnabled"]
call(first+"/players/"+captain,"PUT",{"rank":1},captain_token,409)
before_lock = call(path,token=captain_token)
lock_request = {"locked":True, "roundId":before_lock["currentRound"]["id"], "carVersion":before_lock["carVersion"]}
call(path+"/recruitment","PUT",{**lock_request,"roundId":int(lock_request["roundId"])-1},captain_token,409)
call(path+"/recruitment","PUT",lock_request,captain_token,204)
call(path+"/recruitment","PUT",{"locked":False},captain_token,204)
call(path+"/recruitment","PUT",lock_request,captain_token,409)
assert call(path,token=captain_token)["car"]["status"]=="recruiting"
call(path+"/recruitment","PUT",{"locked":True},captain_token,204)
print("PASS: large round ID locks, reopens and relocks while stale round and roster are rejected")
assert "登记自己的本局名次" in call(path+"/members/"+member,"DELETE",token=member_token,expected=409)["message"]
assert call(path, token=viewer_token)["car"]["memberCount"]==8
assert call(path,token=captain_token)["scoringEnabled"]
car_id=car["car"]["id"]
assert car_id in [item["id"] for item in call("/cars/mine/locked",token=captain_token)]
assert car_id in [item["id"] for item in call("/cars/mine/locked",token=member_token)]
assert car_id not in [item["id"] for item in call("/cars/mine/locked",token=outsider_token)]
assert car_id not in [item["id"] for item in call("/cars", token=viewer_token)]
call("/cars/mine/locked",expected=401)
call(first + "/players/" + captain, "PUT", {"rank": 1}, outsider_token, expected=403)
call(first + "/confirm", "POST", token=captain_token, expected=409)
def claim_first(player_id):
    request=Request(base+first+"/players/"+player_id,method="PUT",
        headers={"Authorization":"Bearer "+member_token,"Content-Type":"application/json"},
        data=b'{"rank":1,"version":0}')
    try:
        with urlopen(request,timeout=10) as response: return response.status
    except HTTPError as error:
        with error: return error.status

with ThreadPoolExecutor(max_workers=2) as pool:
    assert sorted(pool.map(claim_first,[captain,member]))==[204,409]
assert call(path, token=viewer_token)["scores"] == []
call("/me/stats",expected=401)
empty_stats=call("/me/stats",token=captain_token)
assert empty_stats["casual"]["games"]==0
assert empty_stats["carsHosted"]==0 and "goldenDriver" not in empty_stats["achievements"]
assert empty_stats["achievements"]["streaks"]["wins"]=={"current":0,"best":0,"unlockedAt":0,"nextGoal":2}
call(first + "/players/" + member, "PUT", {"rank": 2}, member_token, expected=204)
call(first + "/players/" + captain, "PUT", {"rank": 1}, member_token, expected=204)
call(first + "/players/" + member, "PUT", {"rank": 1}, captain_token, expected=409)
call(first + "/confirm", "POST", token=captain_token, expected=409)
print("PASS: competing rank claims allow exactly one write")
for rank,(extra,_) in enumerate(extras,3):
    call(first+"/players/"+extra,"PUT",{"rank":rank},captain_token,204)
old_card=call(path,token=captain_token)["scorecardVersion"]
call(first+"/players/"+member+"?rank=3","DELETE",token=captain_token,expected=409)
call(first+"/players/"+member+"?rank=2","DELETE",token=captain_token,expected=204)
assert next(score for score in call(path,token=captain_token)["scores"] if score["playerId"]==member)["rank"] is None
call(first+"/confirm","POST",token=captain_token,expected=409)
call(path+"/recruitment","PUT",{"locked":False},captain_token,409)
call(first+"/players/"+member,"PUT",{"rank":2},member_token,204)
for action in ("confirm","disband"):
    call(first+"/"+action+"?snapshot="+old_card,"POST",token=captain_token,expected=409)
    call(first+"/"+action+"?","POST",token=captain_token,expected=409)
call(first + "/confirm", "POST", token=member_token, expected=403)
assert call(first + "/confirm", "POST", token=captain_token)["status"] == "confirmed"
call(first+"/players/"+member+"?rank=2","DELETE",token=captain_token,expected=409)
assert [row["points"] for row in call(path + "/history", token=viewer_token)] == [8,7,6,5,4,3,2,1]
stats=call("/me/stats",token=captain_token)
assert stats["carsJoined"]==1 and stats["casual"]=={"games":1,"points":8,"wins":1,"topFour":1}
assert stats["carsHosted"]==1 and call("/me/stats",token=member_token)["carsHosted"]==0
call("/me/leaderboard-privacy",expected=401)
assert call("/me/leaderboard-privacy",token=captain_token)=={"anonymous":False}
assert call("/leaderboards", token=viewer_token)[0]=={"rank":1,"name":prefix+"captain#1234","anonymous":False,"points":8,"games":1}
call("/me/leaderboard-privacy","PUT",{"anonymous":True},captain_token)
assert call("/leaderboards", token=viewer_token)[0]["name"]=="匿名玩家"
call("/me/leaderboard-privacy","PUT",{"anonymous":False},captain_token)
assert call("/leaderboards", token=viewer_token)[0]["name"]==prefix+"captain#1234"
call("/leaderboards?mode=invalid",expected=400, token=viewer_token)
assert stats["competition"]["games"]==0
snapshot=call(path,token=captain_token)
old_remove=path+"/members/"+member+"?membershipId="+next(m["membershipId"] for m in snapshot["members"] if m["id"]==member)+"&roundId="+snapshot["currentRound"]["id"]+"&carVersion="+snapshot["carVersion"]
second = call(first + "/next", "POST", token=captain_token)
assert second["number"] == 2
call(old_remove,"DELETE",token=captain_token,expected=409)
assert second == call(first + "/next", "POST", token=captain_token)
call(first + "/players/" + captain, "PUT", {"rank": 2}, captain_token, expected=409)
second_path = path + "/rounds/" + second["id"]
call(path + "/recruitment", "PUT", {"locked": True}, captain_token, expected=204)
call(path + "/members/" + member, "DELETE", token=captain_token, expected=204)
call(path + "/join", "POST", token=outsider_token, expected=204)
call(path+"/recruitment","PUT",{"locked":True},captain_token,204)
call(second_path + "/players/" + captain, "PUT", {"rank": 1}, outsider_token, expected=204)
call(path+"/members/"+outsider,"DELETE",token=captain_token,expected=409)
call(path+"/recruitment","PUT",{"locked":False},captain_token,409)
call(second_path + "/players/" + outsider, "PUT", {"rank": 8}, captain_token, expected=204)
for rank,(extra,_) in enumerate(extras,2):
    call(second_path+"/players/"+extra,"PUT",{"rank":rank},captain_token,204)
call(second_path + "/confirm", "POST", token=captain_token)
assert call("/me/stats",token=captain_token)["achievements"]["streaks"]["wins"]=={
    "current":2,"best":2,"unlockedAt":2,"nextGoal":3
}
assert call(path, token=viewer_token)["achievementBadges"][captain]["wins"]==2
third = call(second_path + "/next", "POST", token=captain_token)
third_path = path + "/rounds/" + third["id"]
call(third_path+"/players/"+captain,"PUT",{"rank":2},outsider_token,204)
call(third_path+"/players/"+outsider,"PUT",{"rank":8},outsider_token,204)
call(path+"/members/"+outsider,"DELETE",token=outsider_token,expected=204)
pending=call(path,token=captain_token)
assert pending["car"]["status"]=="locked" and pending["car"]["memberCount"]==7
assert next(score for score in pending["scores"] if score["playerId"]==outsider)["leaving"]
assert all(member["id"]!=outsider for member in pending["members"])
call(third_path+"/players/"+outsider,"PUT",{"rank":8},outsider_token,403)
call(path+"/recruitment","PUT",{"locked":False},captain_token,409)
call(third_path+"/confirm","POST",token=captain_token,expected=409)
for rank,(extra,_) in zip([1,3,4,5,6,7],extras):
    call(third_path+"/players/"+extra,"PUT",{"rank":rank},captain_token,204)
call(third_path+"/confirm","POST",token=captain_token)
assert call("/me/stats",token=captain_token)["achievements"]["streaks"]["wins"]=={
    "current":0,"best":2,"unlockedAt":2,"nextGoal":3
}
assert call("/me/stats",token=outsider_token)["achievements"]["streaks"]["eighths"]=={
    "current":2,"best":2,"unlockedAt":2,"nextGoal":3
}
assert call(path,token=viewer_token)["achievementBadges"][captain]["wins"]==2
print("PASS: interrupted streak retains season badge and preserves historical best")
reopened=call(path, token=viewer_token)
assert reopened["car"]["status"]=="recruiting" and reopened["car"]["memberCount"]==7
assert any(score["playerId"]==outsider and score["rank"]==8 for score in reopened["scores"])
call(third_path + "/disband", "POST", token=captain_token, expected=204)
assert call(path, token=viewer_token)["car"]["status"] == "disbanded"
assert car_id not in [item["id"] for item in call("/cars/mine/locked",token=captain_token)]
assert len(call(path + "/history", token=viewer_token)) == 24
# Verify that invitation acceptance uses the same seat limit as public join.
invite_car=call("/cars","POST",{"title":prefix+"邀请","capacity":2},captain_token,expected=201)["car"]["id"]
invite_path="/cars/"+invite_car
target=call("/me",token=member_token)["gameId"]
other=call("/me",token=outsider_token)["gameId"]
call(invite_path+"/invitations","POST",{"gameId":target},member_token,expected=403)
call(invite_path+"/invitations","POST",{"gameId":target},captain_token,expected=204)
call(invite_path+"/invitations","POST",{"gameId":target},captain_token,expected=204)
call(invite_path+"/invitations","POST",{"gameId":other},captain_token,expected=204)
assert len(call(invite_path+"/invitations",token=captain_token))==2
assert call(invite_path, token=viewer_token)["car"]["startsAt"] is None and call(invite_path, token=viewer_token)["car"]["notes"] == ""
assert call("/cars/invitations/mine",token=member_token)[0]["startsAt"] is None
invite="/cars/invitations/"+call("/cars/invitations/mine",token=member_token)[0]["id"]
competing="/cars/invitations/"+call("/cars/invitations/mine",token=outsider_token)[0]["id"]
call(invite+"/accept","POST",token=outsider_token,expected=403)
call(invite+"/accept","POST",token=member_token,expected=204)
call(invite+"/accept","POST",token=member_token,expected=204)
call(competing+"/accept","POST",token=outsider_token,expected=409)
call(competing+"/decline","POST",token=outsider_token,expected=204)
detail=call(invite_path,token=member_token)
assert detail["car"]["memberCount"]==2 and not detail["scoringEnabled"] and detail["scores"]==[]
assert call("/cars","POST",{"title":"禁止重复发车"},captain_token,409)["carId"]==invite_car
call(invite_path+"/recruitment","PUT",{"locked":True},captain_token,204)
casual=call("/cars","POST",{**create,"title":prefix+"约车"},captain_token,201)
casual_path="/cars/"+casual["car"]["id"]
for _, token in extras[:3]:
    call(casual_path+"/join","POST",token=token,expected=204)
call(casual_path+"/recruitment","PUT",{"locked":True},captain_token,204)
assert not call(casual_path,token=captain_token)["scoringEnabled"]
round_path=casual_path+"/rounds/"+casual["currentRound"]["id"]
call(round_path+"/players/"+captain,"PUT",{"rank":1},captain_token,409)
call(round_path+"/disband","POST",token=captain_token,expected=204)
assert call(casual_path+"/history", token=viewer_token)==[]
stats=call("/me/stats",token=captain_token)
assert stats["carsJoined"]==3 and stats["casual"]["games"]==3
assert stats["carsHosted"]==3
print("PASS: four-player casual car closes without score; eight-player reporting requires full roster")
print("PASS: invitation authorization, deduplication, acceptance, capacity and decline")
call("/auth/logout", "POST", token=member_token, expected=204)
call("/me", token=member_token, expected=401)
print("PASS: MySQL migrations, accounts, concurrent capacity, round reporting, replacement, and history")

instant=call("/cars","POST",{"title":prefix+"队长交接"},captain_token,201)
instant_path="/cars/"+instant["car"]["id"]
def membership_path(detail, pid):
    mid = next(m["membershipId"] for m in detail["members"] if m["id"] == pid)
    return instant_path+"/members/"+pid+"?membershipId="+mid

old_leave = membership_path(instant, captain)
instant_round=instant_path+"/rounds/"+instant["currentRound"]["id"]
for _,token in [*reversed(extras),(outsider,outsider_token)]:
    call(instant_path+"/join","POST",token=token,expected=204)
call(instant_path+"/recruitment","PUT",{"locked":True},captain_token,204)
call(instant_path+"/members/"+captain,"DELETE",token=captain_token,expected=409)
call(instant_round+"/players/"+captain,"PUT",{"rank":1},outsider_token,204)
assert "亲自登记" in call(instant_path+"/members/"+captain,"DELETE",token=captain_token,expected=409)["message"]
call(instant_round+"/players/"+captain,"PUT",{"rank":1},captain_token,204)
call(instant_round+"/players/"+captain,"PUT",{"rank":1},outsider_token,204)
captain_score = instant_round+"/players/"+captain
before_edit = next(score for score in call(instant_path,token=captain_token)["scores"] if score["playerId"]==captain)
assert before_edit["selfReported"]
call(captain_score,"PUT",{"rank":2,"version":before_edit["version"]},captain_token,204)
stale_result = call(captain_score,"PUT",{"rank":1,"version":before_edit["version"]},outsider_token,409)
assert "名次已更新" in stale_result["message"]
after_edit = next(score for score in call(instant_path,token=captain_token)["scores"] if score["playerId"]==captain)
assert after_edit["rank"]==2 and after_edit["selfReported"] and after_edit["version"]>before_edit["version"]
call(captain_score,"PUT",{"rank":1,"version":after_edit["version"]},captain_token,204)
call(f'{captain_score}?rank=1&version={before_edit["version"]}',"DELETE",token=outsider_token,expected=409)
for rank,(pid,token) in enumerate(extras,2):
    call(instant_round+"/players/"+pid,"PUT",{"rank":rank},token,204)
call(instant_round+"/players/"+outsider,"PUT",{"rank":8},outsider_token,204)
assert call(instant_path,token=captain_token)["autoConfirmAt"]
call(instant_round+"/players/"+outsider+"?rank=8","DELETE",token=outsider_token,expected=204)
call(old_leave,"DELETE",token=captain_token,expected=204)
call(old_leave,"DELETE",token=captain_token,expected=204)
remaining=call(instant_path,token=outsider_token)
assert remaining["car"]["memberCount"]==7 and remaining["scoringEnabled"]
assert next(score for score in remaining["scores"] if score["playerId"]==captain)["leaving"]
successor, successor_token = extras[-1]
assert remaining["car"]["captainId"] == successor
assert call(instant_path, token=captain_token)["leftThisRound"]
call(instant_round+"/confirm", "POST", token=captain_token, expected=403)
call(instant_path+"/members/"+outsider, "DELETE", token=captain_token, expected=403)
call(instant_path+"/recruitment", "PUT", {"locked":False}, successor_token, 409)
call(instant_round+"/players/"+outsider,"PUT",{"rank":8},outsider_token,204)
assert call(instant_path, token=successor_token)["autoConfirmAt"]
call(instant_round+"/confirm","POST",token=successor_token)
assert call(instant_path, token=successor_token)["car"]["status"] == "recruiting"
history = call(instant_path+"/history", token=viewer_token)
assert len(history) == 8
old_kick = membership_path(remaining, outsider)
call(old_kick, "DELETE", token=successor_token, expected=204)
for pid, joining, actor, stale in [(captain,captain_token,captain_token,old_leave),
                                    (outsider,outsider_token,successor_token,old_kick)]:
    call(instant_path+"/join","POST",token=joining,expected=204)
    fresh = membership_path(call(instant_path,token=joining), pid)
    assert fresh != stale
    call(stale,"DELETE",token=actor,expected=409)
    snapshot=call(instant_path,token=actor)
    call(instant_path+"/members/"+pid+"?roundId="+snapshot["currentRound"]["id"]+"&carVersion="+snapshot["carVersion"],"DELETE",token=actor,expected=409)
    assert membership_path(call(instant_path,token=joining), pid) == fresh
    call(fresh,"DELETE",token=actor,expected=204)
    call(fresh,"DELETE",token=actor,expected=204)
    assert call(instant_path,token=actor)["car"]["memberCount"] == 6
assert call(instant_path, token=successor_token)["car"]["memberCount"] == 6
for token in [captain_token,viewer_token]:
    call(instant_path+"/join","POST",token=token,expected=204)
call(instant_path+"/recruitment","PUT",{"locked":True},successor_token,204)
second_round = call(instant_round+"/next","POST",token=successor_token)
second_path = instant_path+"/rounds/"+second_round["id"]
roster = call(instant_path, token=successor_token)["scores"]
assert len(roster) == 8 and all(row["playerId"] != outsider for row in roster)
assert call(instant_path+"/history", token=viewer_token) == history
for rank, row in enumerate(roster, 1):
    call(second_path+"/players/"+row["playerId"],"PUT",{"rank":rank},successor_token,204)
call(second_path+"/disband","POST",token=successor_token,expected=204)
assert len(call(instant_path+"/history", token=viewer_token)) == 16
print("PASS: captain handover, confirmation, removal, refill and next round")

if os.environ.get("JIUGUAN_TEST_SOCKET") or os.environ.get("JIUGUAN_TEST_MYSQL_HOST"):
    # 首位候选受限时跳过，无人可接任时连同下车标记一起回滚。
    hand = call("/cars","POST",{"title":prefix+"接任资格"},captain_token,201)
    hand_path = "/cars/"+hand["car"]["id"]
    candidates = [*extras,(outsider,outsider_token)]
    for _, t in candidates:
        call(hand_path+"/join","POST",token=t,expected=204)
    call(hand_path+"/recruitment","PUT",{"locked":True},captain_token,204)
    call(hand_path+"/rounds/"+hand["currentRound"]["id"]+"/players/"+captain,"PUT",{"rank":1},captain_token,204)
    ids = ",".join(str(int(pid)) for pid,_ in candidates)
    try:
        subprocess.run(mysql_command(f"UPDATE app_users SET status='restricted' WHERE id IN ({ids})"),check=True)
        call(hand_path+"/members/"+captain,"DELETE",token=captain_token,expected=409)
        unchanged = call(hand_path,token=captain_token)
        assert unchanged["car"]["memberCount"] == 8 and unchanged["car"]["captainId"] == captain
        assert not any(score["leaving"] for score in unchanged["scores"])
        subprocess.run(mysql_command(f"UPDATE app_users SET status='active' WHERE id IN ({ids}) AND id <> {int(extras[0][0])}"),check=True)
        call(hand_path+"/members/"+captain,"DELETE",token=captain_token,expected=204)
        assert call(hand_path,token=captain_token)["car"]["captainId"] == extras[1][0]
    finally:
        subprocess.run(mysql_command(f"UPDATE app_users SET status='active' WHERE id IN ({ids})"),check=True)
    for rank,(pid,_) in enumerate(candidates,2):
        call(hand_path+"/rounds/"+hand["currentRound"]["id"]+"/players/"+pid,"PUT",{"rank":rank},extras[1][1],204)
    call(hand_path+"/rounds/"+hand["currentRound"]["id"]+"/disband","POST",token=extras[1][1],expected=204)
    print("PASS: successor eligibility and handover rollback")

    auto=call("/cars","POST",{"title":prefix+"自动结算"},captain_token,201)
    auto_path="/cars/"+auto["car"]["id"]
    auto_round=auto["currentRound"]["id"]
    score_path=auto_path+"/rounds/"+auto_round
    for _,token in [*extras,(outsider,outsider_token)]:
        call(auto_path+"/join","POST",token=token,expected=204)
    call(auto_path+"/recruitment","PUT",{"locked":True},captain_token,204)
    call(auto_path+"/members/"+outsider,"DELETE",token=outsider_token,expected=409)
    call(score_path+"/players/"+outsider,"PUT",{"rank":8},outsider_token,204)
    call(auto_path+"/members/"+outsider,"DELETE",token=outsider_token,expected=204)
    for rank,(pid,_) in enumerate(extras,2):
        call(score_path+"/players/"+pid,"PUT",{"rank":rank},captain_token,204)
    call(score_path+"/players/"+captain,"PUT",{"rank":1},captain_token,204)
    deadline=call(auto_path,token=captain_token)["autoConfirmAt"]
    assert deadline and call(auto_path, token=viewer_token)["car"]["status"]=="locked"
    call(score_path+"/players/"+captain,"PUT",{"rank":1},captain_token,204)
    assert call(auto_path,token=captain_token)["autoConfirmAt"]==deadline
    call(score_path+"/players/"+captain+"?rank=1","DELETE",token=captain_token,expected=204)
    assert call(auto_path,token=captain_token)["autoConfirmAt"] is None
    call(score_path+"/players/"+captain,"PUT",{"rank":1},captain_token,204)
    subprocess.run(mysql_command(
        f"UPDATE car_round_players SET reported_at=UTC_TIMESTAMP(6)-INTERVAL 16 MINUTE WHERE round_id={int(auto_round)}"),
        check=True)
    for _ in range(30):
        finished=call(auto_path, token=viewer_token)
        if finished["car"]["status"]=="disbanded": break
        time.sleep(.25)
    assert finished["autoConfirmedAndDisbanded"] and finished["currentRound"]["status"]=="confirmed"
    assert len(call(auto_path+"/history", token=viewer_token))==8
    print("PASS: immediate departure with rank retained, deadline reset, and automatic confirmation plus disband")

first_car=call("/cars","POST",{},captain_token,201)["car"]
first_auto=first_car["title"]
call("/cars/"+first_car["id"]+"/recruitment","PUT",{"locked":True},captain_token,204)
assert first_auto.startswith("车")
number=int(first_auto.removeprefix("车"))
custom_car=call("/cars","POST",{"title":"自定义邀约"},captain_token,201)["car"]
assert custom_car["title"]=="自定义邀约"
call("/cars/"+custom_car["id"]+"/recruitment","PUT",{"locked":True},captain_token,204)
with ThreadPoolExecutor(max_workers=2) as pool:
    titles=list(pool.map(lambda token: call("/cars","POST",{"title":"  "},token,201)["car"]["title"],
                         [captain_token,outsider_token]))
assert set(titles)=={f"车{number+2}",f"车{number+3}"}
print("PASS: daily automatic titles, custom names, and concurrent car creation")

_, double_join=player("doublejoin")
_, second_captain=player("othercaptain")
other_car=call("/cars","POST",{"title":"并发上车二"},second_captain,201)["car"]["id"]
active_car=next(car["id"] for car in call("/cars", token=viewer_token) if car["captainId"]==captain)
def join_competing(car_id):
    request=Request(base+"/cars/"+car_id+"/join",method="POST",headers={"Authorization":"Bearer "+double_join})
    try:
        with urlopen(request,timeout=10) as response: return response.status
    except HTTPError as error:
        with error: return error.status
with ThreadPoolExecutor(max_workers=2) as pool:
    assert sorted(pool.map(join_competing,[active_car,other_car]))==[204,409]
call("/cars/"+first_car["id"]+"/recruitment","PUT",{"locked":False},captain_token,409)
print("PASS: simultaneous recruiting join prevented; conflicting reopen rejected")

new_password="new-local-smoke-password"
password_update={"currentPassword":password,"newPassword":new_password}
call("/me/password","PUT",password_update,expected=401)
call("/me/password","PUT",{**password_update,"currentPassword":"wrong-local-password"},captain_token,400)
call("/me/password","PUT",{**password_update,"newPassword":password},captain_token,400)
call("/me/password","PUT",password_update,captain_token,204)
call("/me",token=captain_token,expected=401)
call("/auth/login","POST",{"username":prefix+"captain","password":password},expected=401)
updated_token=call("/auth/login","POST",{"username":prefix+"captain#1234","password":new_password})["token"]
assert call("/me",token=updated_token)["id"]==captain
print("PASS: player password change verifies current password and invalidates old sessions")
