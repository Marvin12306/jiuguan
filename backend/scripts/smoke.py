"""Exercise the car workflow against a disposable backend/database."""
import json
import os
import uuid
from concurrent.futures import ThreadPoolExecutor
from urllib.error import HTTPError
from urllib.request import Request, urlopen

base = os.environ.get("JIUGUAN_API", "http://127.0.0.1:8080/api/v1")
prefix = uuid.uuid4().hex[:9]
password = "local-smoke-password"


def call(path, method="GET", body=None, token=None, expected=200):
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
candidate1 = player("first")
candidate2 = player("second")
for invalid in ["麦芽", "麦芽#abc", "麦 芽#2026", "#2026", "麦芽＃2026"]:
    call("/auth/register", "POST", {"username": prefix + "invalid", "gameId": invalid, "password": password}, expected=400)
assert len(call("/event-rule-templates")) == 3
create = {"title": prefix, "startsAt": "2027-01-01T12:00:00Z"}
call("/cars", "POST", create, expected=401)
car = call("/cars", "POST", create, captain_token, expected=201)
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
call(path+"/recruitment","PUT",{"locked":True},captain_token,204)
assert call(path,token=captain_token)["scoringEnabled"]
car_id=car["car"]["id"]
assert car_id in [item["id"] for item in call("/cars/mine/locked",token=captain_token)]
assert car_id in [item["id"] for item in call("/cars/mine/locked",token=member_token)]
assert car_id not in [item["id"] for item in call("/cars/mine/locked",token=outsider_token)]
assert car_id not in [item["id"] for item in call("/cars")]
call("/cars/mine/locked",expected=401)
call(first + "/players/" + captain, "PUT", {"rank": 1}, outsider_token, expected=403)
call(first + "/confirm", "POST", token=captain_token, expected=409)
def claim_first(player_id):
    request=Request(base+first+"/players/"+player_id,method="PUT",
        headers={"Authorization":"Bearer "+member_token,"Content-Type":"application/json"},
        data=b'{"rank":1}')
    try:
        with urlopen(request,timeout=10) as response: return response.status
    except HTTPError as error:
        with error: return error.status

with ThreadPoolExecutor(max_workers=2) as pool:
    assert sorted(pool.map(claim_first,[captain,member]))==[204,409]
assert call(path)["scores"] == []
call("/me/stats",expected=401)
assert call("/me/stats",token=captain_token)["casual"]["games"]==0
call(first + "/players/" + member, "PUT", {"rank": 2}, member_token, expected=204)
call(first + "/players/" + captain, "PUT", {"rank": 1}, member_token, expected=204)
call(first + "/players/" + member, "PUT", {"rank": 1}, captain_token, expected=409)
call(first + "/confirm", "POST", token=captain_token, expected=409)
print("PASS: competing rank claims allow exactly one write")
for rank,(extra,_) in enumerate(extras,3):
    call(first+"/players/"+extra,"PUT",{"rank":rank},captain_token,204)
call(first + "/confirm", "POST", token=member_token, expected=403)
assert call(first + "/confirm", "POST", token=captain_token)["status"] == "confirmed"
assert [row["points"] for row in call(path + "/history")] == [8,7,6,5,4,3,2,1]
stats=call("/me/stats",token=captain_token)
assert stats["carsJoined"]==1 and stats["casual"]=={"games":1,"points":8,"wins":1,"topFour":1}
assert stats["competition"]["games"]==0
second = call(first + "/next", "POST", token=captain_token)
assert second["number"] == 2
assert second == call(first + "/next", "POST", token=captain_token)
call(first + "/players/" + captain, "PUT", {"rank": 2}, captain_token, expected=409)
second_path = path + "/rounds/" + second["id"]
call(path + "/recruitment", "PUT", {"locked": True}, captain_token, expected=204)
call(path + "/members/" + member, "DELETE", token=captain_token, expected=204)
call(path + "/join", "POST", token=outsider_token, expected=204)
call(path+"/recruitment","PUT",{"locked":True},captain_token,204)
call(second_path + "/players/" + captain, "PUT", {"rank": 1}, outsider_token, expected=204)
call(second_path + "/players/" + outsider, "PUT", {"rank": 8}, captain_token, expected=204)
for rank,(extra,_) in enumerate(extras,2):
    call(second_path+"/players/"+extra,"PUT",{"rank":rank},captain_token,204)
call(second_path + "/confirm", "POST", token=captain_token)
call(second_path + "/disband", "POST", token=captain_token, expected=204)
assert call(path)["car"]["status"] == "disbanded"
assert car_id not in [item["id"] for item in call("/cars/mine/locked",token=captain_token)]
assert len(call(path + "/history")) == 16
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
assert call(invite_path)["car"]["startsAt"] is None and call(invite_path)["car"]["notes"] == ""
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
casual=call("/cars","POST",{**create,"title":prefix+"约车"},captain_token,201)
casual_path="/cars/"+casual["car"]["id"]
for _, token in extras[:3]:
    call(casual_path+"/join","POST",token=token,expected=204)
call(casual_path+"/recruitment","PUT",{"locked":True},captain_token,204)
assert not call(casual_path,token=captain_token)["scoringEnabled"]
round_path=casual_path+"/rounds/"+casual["currentRound"]["id"]
call(round_path+"/players/"+captain,"PUT",{"rank":1},captain_token,409)
call(round_path+"/disband","POST",token=captain_token,expected=204)
assert call(casual_path+"/history")==[]
stats=call("/me/stats",token=captain_token)
assert stats["carsJoined"]==3 and stats["casual"]["games"]==2
print("PASS: four-player casual car closes without score; eight-player reporting requires full roster")
print("PASS: invitation authorization, deduplication, acceptance, capacity and decline")
call("/auth/logout", "POST", token=member_token, expected=204)
call("/me", token=member_token, expected=401)
print("PASS: MySQL migrations, accounts, concurrent capacity, round reporting, replacement, and history")
