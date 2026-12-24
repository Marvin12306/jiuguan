"""Exercise manual season switching and hosted round attribution in an isolated MySQL database."""
import json
import os
import subprocess
import time
from datetime import datetime, timedelta, timezone
from concurrent.futures import ThreadPoolExecutor
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from action_snapshot import action_path

player_api = os.environ["JIUGUAN_API"]
admin_api = os.environ["JIUGUAN_ADMIN_API"]
schema = os.environ["JIUGUAN_TEST_DB_NAME"]
assert schema.startswith("jg_season_")
password = "LocalSeasonRegression!"

def sql(statement):
    command = ["mysql", "--no-defaults", "-uroot", "--socket="+os.environ["JIUGUAN_TEST_SOCKET"],
               "-N", schema, "-e", statement]
    return subprocess.check_output(command, text=True).strip()

def run_sql_file(path):
    command = ["mysql", "--no-defaults", "-uroot", "--socket="+os.environ["JIUGUAN_TEST_SOCKET"], schema]
    with open(path, encoding="utf-8") as source:
        subprocess.run(command, stdin=source, check=True, text=True)

def request(path, method="GET", token=None, body=None, expected=200, *, admin=False):
    path = action_path(path, method, lambda url: request(url, token=token))
    if path.endswith("/recruitment") and method=="PUT" and "carVersion" not in body:
        snapshot = request(path.split("/recruitment")[0], token=token)
        body = {**body,"roundId":snapshot["currentRound"]["id"],"carVersion":snapshot["carVersion"]}

    headers = {"Content-Type":"application/json"}
    if token:
        headers["Authorization"] = "Bearer "+token
    req = Request((admin_api if admin else player_api)+path, method=method, headers=headers,
                  data=json.dumps(body).encode() if body is not None else None)
    try:
        response = urlopen(req, timeout=10)
    except HTTPError as e:
        response = e
    with response:
        data = response.read()
        assert response.code in (expected if isinstance(expected, tuple) else (expected,)), (path, response.code, data)
        if isinstance(expected, tuple):
            return response.code
        return json.loads(data) if data else None

def register(index):
    credentials = {"username":f"season_player_{index}","password":password}
    user = request("/auth/register","POST",body={**credentials,"gameId":f"SeasonPlayer{index}#1000"},expected=201)
    return user["id"],request("/auth/login","POST",body=credentials)["token"]

users = [register(index) for index in range(8)]
# 只读旁观者：接口一律要求登录，原先的匿名读取改用这个账号。
# 不放进 users，避免影响按名次排布的八人车队和赞助排行。
_, viewer = register(8)
captain, token = users[0]
sql(f"UPDATE app_users SET is_platform_admin=1 WHERE id={int(captain)}")
admin_token = request("/auth/login","POST",body={"username":"season_player_0","password":password},admin=True)["token"]
assert request("/seasons", token=viewer) == []
request("/seasons", expected=401)
assert request("/me/stats/seasons",token=token)==[]
request("/admin/seasons","GET",token,expected=(401,403),admin=True)

car = request("/cars","POST",token,{"title":"赛季验收","capacity":8},201)
first_car_id=car["car"]["id"]
car_path = "/cars/"+car["car"]["id"]
for _, teammate in users[1:]:
    request(car_path+"/join","POST",teammate,expected=204)
request(car_path+"/recruitment","PUT",token,{"locked":True},204)

def report_round(order=users):
    current = request(car_path,token=token)
    round_id = current["currentRound"]["id"]
    round_path = car_path+"/rounds/"+round_id
    scores = {score["playerId"]:score["version"] for score in current["scores"]}
    for rank,(pid,_) in enumerate(order,1):
        request(round_path+"/players/"+pid,"PUT",token,{"rank":rank,"version":scores[pid]},204)
    return round_path,round_id

def advance(round_path):
    request(round_path+"/next","POST",token)

def count(season=None):
    rows = request("/leaderboards?mode=hosting"+("&season="+season if season else ""), token=viewer)
    return rows[0]["games"] if rows else 0

history,_ = report_round()
request(history+"/confirm","POST",token)
assert count("all")==1 and count()==1

# 首次部署时由初始化脚本建立真实 S1，并回填此前已经确认的对局。
initializer = os.path.join(os.path.dirname(__file__), "initial_season_s1.sql")
run_sql_file(initializer)
run_sql_file(initializer)
s1 = request("/seasons", token=viewer)[0]
assert s1["name"]=="S1" and s1["endsAt"] is None
assert request("/me/stats/seasons",token=token)==[{"id":s1["id"],"name":"S1","current":True}]
assert sql("SELECT COUNT(*) FROM community_seasons")=="1"
assert sql("SELECT COUNT(*) FROM season_hosted_rounds")=="1"
assert count()==count(s1["id"])==count("all")==1
assert request("/me/stats?season="+s1["id"],token=token)["casual"]["games"]==1
assert sql("SELECT wins_current FROM season_achievement_progress WHERE user_id="+str(int(captain)))=="1"

def switch(name, current, expected=204):
    return request("/admin/seasons","POST",admin_token,{"name":name,"expectedSeasonId":current},expected,admin=True)

switch("第二赛季",s1["id"])
a = request("/seasons", token=viewer)[0]["id"]
assert count()==count(a)==count("all")==0
assert request("/me/stats?season=current",token=token)["casual"]["games"]==0
request("/me/stats?season=invalid",token=token,expected=400)
request("/me/stats?season=9999999",token=token,expected=404)
def hall(who=token,season="0"):
    return request("/me/crown?season="+season,token=who)

assert not hall()["enabled"]
request("/admin/crown/"+a,"POST",admin_token,expected=204,admin=True)
assert hall()["enabled"] and not hall()["changes"]
advance(history)
first,_ = report_round()
with ThreadPoolExecutor(max_workers=2) as executor:
    outcomes = list(executor.map(lambda _:request(first+"/confirm","POST",token,expected=(200,409)),range(2)))
assert 200 in outcomes and count(a)==1
advance(first)
second,_ = report_round()
request(second+"/confirm","POST",token)
assert count()==count("all")==2

assert [x["kind"] for x in hall()["changes"]]==["DEFEND","CLAIM"]
wear=dict(season=a,main="throne",extras=[],hideCrown=True)
request("/me/crown/display","PUT",token,wear,204)
assert hall(viewer)["reign"]["holder"]=="匿名王者"
assert all(x["name"]=="匿名王者" for x in hall(viewer)["changes"])
tags=request(car_path,token=viewer)["achievementBadges"][captain]
assert not tags["crown"]["king"] and tags["wins"]==0 and tags["crown"]["main"]=="throne"
request("/me/crown/display","PUT",token,dict(wear,main=None,hideCrown=False),204)

def achievements(token):
    return request("/me/achievements", token=token)

eighth, eighth_token = users[-1]
assert achievements(token)["streaks"]["wins"]["unlockedAt"]==2
assert achievements(eighth_token)["streaks"]["eighths"]["unlockedAt"]==2
assert request(car_path, token=viewer)["achievementBadges"][captain]["wins"]==2
request("/me/achievements/visibility","PUT",token,["wins","wins"],204)
assert achievements(token)["hidden"]==[]
request("/me/achievements/display","PUT",token,{"primary":"eighths","hidden":["wins","wins"]},204)
assert achievements(token)["hidden"]==["wins"]
assert achievements(token)["streaks"]["wins"]["unlockedAt"]==2
assert request(car_path, token=viewer)["achievementBadges"].get(captain,{}).get("wins",0)==0
request("/me/achievements/visibility","PUT",token,["unknown"],400)
request("/me/achievements/visibility","PUT",token,[],204)

for index,(pid,_) in enumerate(users[:5]):
    amount = 5000 if index >= 3 else 3000-index*1000
    confirmed = "UTC_TIMESTAMP(6)" if index != 4 else "NULL"
    sql(f"""INSERT INTO community_pool_donations(submitted_by,amount_fen,public_anonymous,request_key,confirmed_at)
         VALUES({int(pid)},{amount},{int(index==3)},'season-regression',{confirmed})""")
assert [achievements(session)["sponsorPlace"] for _,session in users[:5]]==[1,2,3,None,None]
assert request(car_path, token=viewer)["achievementBadges"][captain]["sponsorPlace"]==1
request("/me/achievements/visibility","PUT",token,["sponsor"],204)
assert "sponsorPlace" not in request(car_path, token=viewer)["achievementBadges"][captain]

advance(second)
interrupt,_ = report_round(list(reversed(users)))
request(interrupt+"/confirm","POST",token)
assert achievements(token)["streaks"]["wins"]=={"current":0,"best":2,"unlockedAt":2,"nextGoal":3}
assert achievements(eighth_token)["streaks"]["eighths"]["unlockedAt"]==2
advance(interrupt)
third,round_id = report_round()
with ThreadPoolExecutor(max_workers=2) as executor:
    outcomes = list(executor.map(lambda _:switch("第三赛季",a,(204,409)),range(2)))
assert sorted(outcomes)==[204,409]
active,previous = request("/seasons", token=viewer)[:2]
b = active["id"]
assert not hall()["changes"] and hall(token,a)["tiers"]["rollerCoaster"]==1
assert hall(eighth_token,a)["tiers"]["comeback"]==1
assert previous["id"]==a and previous["endsAt"]==active["startsAt"]
assert count()==count(b)==count(a)==count("all")==0
assert achievements(token)["history"]==[{"id":a,"name":"第二赛季","wins":2,"eighths":0}]
assert request("/me/stats",token=token)["achievements"]["history"]==[]
assert request(car_path, token=viewer).get("achievementBadges",{}).get(captain,{}).get("wins",0)==0

# Use the real scheduled confirmation path for a scorecard entered before the switch.
sql(f"UPDATE car_round_players SET reported_at=UTC_TIMESTAMP(6)-INTERVAL 16 MINUTE WHERE round_id={int(round_id)}")
for _ in range(100):
    if count(b)==1:
        break
    time.sleep(.15)
assert count()==count(b)==count(a)==count("all")==1
request(third+"/confirm","POST",token,expected=(200,409))
assert count(b)==1
assert sql("SELECT COUNT(*) FROM season_hosted_rounds")=="5"
request("/me/leaderboard-privacy","PUT",token,{"anonymous":True})
row = request("/leaderboards?mode=hosting&season="+a, token=viewer)[0]
assert row["anonymous"] and row["name"]=="匿名玩家"
print("PASS: hosting leaderboard always uses current season, same car counts each confirmed round, manual/automatic confirmation and season cutover retain counts",flush=True)

deadline = datetime.now(timezone.utc) + timedelta(minutes=5)
event = request("/events","POST",token,{"title":"赛季跨玩法验收","capacity":8,"templateId":1,
    "instructions":"验证赛事和日常共同累积进度","signupClosesAt":deadline.isoformat()},201)["event"]
event_path = "/events/"+event["id"]
request("/events/mine/registrations",expected=401)
for index, (_, participant) in enumerate(users):
    if index==1:
        assert request("/events/mine/registrations",token=participant)=={}
    request(event_path+"/registration","POST",participant)
assert request("/events/mine/registrations",token=token)=={event["id"]:"confirmed"}
for _ in range(40):
    desks = request(event_path+"/scores",token=token)["desks"]
    if desks and desks[0]["open"]:
        break
    time.sleep(.25)
assert desks and desks[0]["open"]
desk = desks[0]
seats = sorted(desk["seats"],key=lambda seat: 0 if seat["playerId"]==captain else 2 if seat["playerId"]==eighth else 1)
game = event_path+"/scores/desks/"+desk["id"]+"/games/1"
for rank,seat in enumerate(seats,1):
    request(game+"/seats/"+seat["id"],"PUT",token,{"rank":rank,"version":0},204)
# 后台先看到完整成绩。玩家端取消又重新填回同一名次，旧后台确认必须失败。
admin_card=request("/admin"+event_path,token=admin_token,admin=True)["scoreboard"]["desks"][0]
old_snapshot=admin_card["scorecardVersion"]
seat=next(row for row in admin_card["seats"] if row["rank"]==1)
seat_url=game+"/seats/"+seat["id"]
request(seat_url+"?rank=1&version="+str(seat["version"]),"DELETE",token,expected=204)
request(seat_url,"PUT",token,{"rank":1,"version":seat["version"]+1},204)
request("/admin"+game+"/confirm?snapshot="+old_snapshot,"POST",admin_token,expected=409,admin=True)
fresh=request(event_path+"/scores",token=token)["desks"][0]["scorecardVersion"]
assert fresh and fresh != old_snapshot
def confirm_current(as_admin):
    return request(("/admin" if as_admin else "")+game+"/confirm?snapshot="+fresh,
                   "POST",admin_token if as_admin else token,expected=(204,409),admin=as_admin)
with ThreadPoolExecutor(max_workers=2) as executor:
    confirms = list(executor.map(confirm_current, (False,True)))
assert sorted(confirms)==[204,409]
assert [x["kind"] for x in hall()["changes"]]==["DEFEND","CLAIM"]
assert sql("SELECT COUNT(*) FROM crown_game")=="5"
print("PASS: crown activation, privacy, season reset, car and event ordering")
print("PASS: stale admin confirmation rejected, current admin/player race settles once")
options=request("/me/stats/seasons",token=token)
assert [item["id"] for item in options]==[b,a,s1["id"]]
assert [item["current"] for item in options]==[True,False,False]
for season, rounds, events in [(s1["id"],1,0),("all",5,1),(a,3,0),(b,1,1),("current",1,1)]:
    view = request("/me/stats?season="+season,token=token)
    assert view["carsHosted"]==view["casual"]["games"]==rounds
    assert view["eventsPlayed"]==view["competition"]["games"]==events
    assert view["competition"]["wins"]==events
    assert request("/me/stats?season="+season,token=eighth_token)["carsHosted"]==0
assert request("/me/stats?season=all",token=token)["carsHosted"]==5
assert request("/me/stats",token=token)["carsHosted"]==1
assert achievements(token)["streaks"]["wins"]["current"]==2
assert achievements(eighth_token)["streaks"]["eighths"]["current"]==2
assert achievements(token)["streaks"]["wins"]["unlockedAt"]==2
print("PASS: real S1 initialization is idempotent; both modes share progress and seasonal archives remain correct",flush=True)

# 第 5 局由定时任务确认并解散，另一辆车连打 5 局也应在累计第 10 局获奖。
car=request("/cars","POST",token,{"title":"车夫累计验收","capacity":8},201)
car_path="/cars/"+car["car"]["id"]
for _,teammate in users[1:]:
    request(car_path+"/join","POST",teammate,expected=204)
request(car_path+"/recruitment","PUT",token,{"locked":True},204)
for total in range(6,11):
    game,_=report_round()
    request(game+"/confirm","POST",token)
    assert bool(achievements(token).get("goldenDriver")) == (total==10)
    if total<10: advance(game)
print("PASS: golden driver awarded at ten confirmed rounds across two cars")

# 改动最早一局的冠军，后续卫冕应该变成夺冠；还原后进度与历史应一致。
def correct_car(car, game_id):
    url="/admin/corrections/cars/"+car
    rows=[r for r in request(url,token=admin_token,admin=True) if str(r["game"])==str(game_id)]
    assert len(rows)==8
    request(url,"POST",admin_token,dict(first=rows[0],second=rows[1],reason="验证王冠回放"),admin=True)

original=hall()
correct_car(first_car_id,round_id)
assert hall()["progress"]["takeovers"]==original["progress"]["takeovers"]+1
correct_car(first_car_id,round_id)
assert original==hall()
print("PASS: score correction changes downstream crown; restoring ranks restores progress and history")
