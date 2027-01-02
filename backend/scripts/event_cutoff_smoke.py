"""Run with isolated player/admin APIs and a disposable test DB. No production data."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
import json
import os
import subprocess
import time
import uuid
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from urllib.parse import quote, urlparse

api = os.environ["JIUGUAN_API"]
admin_api = os.environ["JIUGUAN_ADMIN_API"]
if not all(urlparse(url).hostname in ("localhost", "127.0.0.1") for url in (api, admin_api)):
    raise RuntimeError("Use local player and admin APIs only")
if "test" not in os.environ["JIUGUAN_TEST_DB_NAME"].lower() or not os.environ.get("JIUGUAN_TEST_SOCKET"):
    raise RuntimeError("Use an isolated MySQL socket and a disposable database named with 'test'")
prefix = "cut" + uuid.uuid4().hex[:8]
password = "local-cutoff-tests"


def sql(statement):
    return subprocess.check_output(["mysql", "--no-defaults", "--socket="+os.environ["JIUGUAN_TEST_SOCKET"],
        "-uroot", "-BN", os.environ["JIUGUAN_TEST_DB_NAME"], "-e", statement], text=True).strip()


def call(path, token=None, data=None, expected=200, method=None, base=api):
    headers = {"Content-Type":"application/json"}
    if token:
        headers["Authorization"] = "Bearer " + token
    body = json.dumps(data).encode() if data is not None else None
    try:
        result = urlopen(Request(base+path, data=body, headers=headers, method=method), timeout=12)
    except HTTPError as e:
        result = e
    with result:
        raw = result.read()
        if isinstance(expected, tuple):
            assert result.code in expected, (path, raw)
            return result.code
        assert result.code == expected, (path, result.code, raw[:400])
        return json.loads(raw) if raw else None


def player(i):
    user = dict(username=prefix+str(i), password=password)
    call("/auth/register", data=dict(user, gameId=user["username"]+"#2026"), expected=201)
    return call("/auth/login", data=user)["token"]


def later(minutes):
    return (datetime.now(timezone.utc)+timedelta(minutes=minutes)).isoformat()


with ThreadPoolExecutor(4) as workers:
    players = list(workers.map(player, range(34)))
host = players[0]
admin_id = int(call("/me", players[-1])["id"])
if sql(f"SELECT game_id FROM app_users WHERE id={admin_id}") != prefix+"33#2026":
    raise RuntimeError("Test DB and API must point to the same disposable instance")
sql(f"UPDATE app_users SET is_platform_admin=1 WHERE id={admin_id} AND game_id='{prefix}33#2026'")
admin = call("/auth/login", data=dict(username=prefix+"33",password=password), base=admin_api)["token"]


def template(mode):
    return call("/event-rule-templates", host, dict(title="整桌测试"+mode, singleTable=False,
        regularGames=3, finalGames=3, finalKind="fixed_games", advanceTotals="16,8", teamMode=mode,
        teamSize=2, advanceByTeamScore=True), 201)["id"]


random_rule = template("random")
free_rule = template("free")


def create(size=32, template_id=random_rule, **opt):
    config = dict(title="截止分桌"+prefix, capacity=size, templateId=template_id, instructions="保留原赛制",
                  signupClosesAt=later(30), startsAt=later(120))
    config.update(opt)
    return "/events/" + call("/events", host, config, 201)["event"]["id"]


def expire(path, expected="draw_blocked"):
    event = int(path.split("/")[-1])
    sql(f"UPDATE events SET signup_closes_at=UTC_TIMESTAMP(6)-INTERVAL 1 SECOND WHERE id={event}")
    for _ in range(60):
        detail = call(path, host)
        if detail["event"]["status"] == expected:
            return detail
        time.sleep(.15)
    raise AssertionError((detail["event"]["status"], detail["drawIssue"]))


def enroll(path, count):
    for token in players[:count]:
        assert call(path+"/registration", token, {})["status"] == "confirmed"


def confirm(path, detail, token=host, expected=204, base=api):
    return call(path+"/confirm-reduction?snapshot="+detail["cutoffPlan"]["snapshot"], token,
                {}, expected, base=base)


def withdraw(path, token):
    snapshot = call(path, token)["withdrawalVersion"]
    call(path+"/registration?snapshot="+snapshot, token, expected=204, method="DELETE")


def name(i):
    return prefix+str(i)+"#2026"


path = create(seatingMode="random", firstRoundTeamLimit=1)
enroll(path,30)
reserve = path+"/reserve-registration"
call(reserve, players[30], {}, 409)
withdraw(path,players[1])
call(path+"/registration", players[1], {})
detail = expire(path)
p = detail["cutoffPlan"]
assert (p["players"], p["tables"]) == (24,3) and not detail["tables"] and not detail["teams"]
assert p["toWaitlist"] == [name(i) for i in [25,26,27,28,29,1]]
assert detail["reserveSignupOpen"] and not detail["reserveInvitationsOpen"]
assert not call(path,players[2]).get("cutoffPlan")
confirm(path, detail, players[2], 403)
call(path+"/confirm-reduction?snapshot=wrong",host,{},409)
call(reserve,players[0],{},409)
assert call(reserve,players[30],{})["status"]=="waitlisted"
with ThreadPoolExecutor(2) as workers:
    codes=list(workers.map(lambda _:confirm(path,detail,expected=(204,409)),range(2)))
assert sorted(codes)==[204,409]
d=call(path,host)
assert d["event"]["capacity"]==24 and d["event"]["confirmed"]==24 and d["event"]["waiting"]==7
assert len(d["teams"])==12 and len(d["tables"])==3
assert all(len(t["seats"])==8 and t["advanceTotal"]==16 and len({s["teamName"] for s in t["seats"]})==8 for t in d["tables"])
assert [r["displayName"] for r in d["registrants"] if r["status"]=="waitlisted"]==p["toWaitlist"]+[name(30)]
assert call(reserve,players[31],{})["status"]=="waitlisted"
assert call(reserve,players[31],{})["status"]=="waitlisted"
assert call(path, host)["tables"]==d["tables"]
withdraw(path,players[30])
assert call(path,host)["event"]["waiting"]==7
withdraw(path,players[2])
assert call(path,players[25])["myRegistration"]=="confirmed"
call(reserve,players[2],{},409)
sql("UPDATE events SET starts_at=signup_closes_at+INTERVAL 1 MICROSECOND WHERE id="+str(int(path.split("/")[-1])))
assert not call(path,host)["reserveSignupOpen"]
call(reserve, players[30], {},409)
print("PASS: 30/32 confirmed 3 tables, ordered waitlist, concurrent confirmation, replacements and deadline")

# 模拟协作杯：网页提交随机分桌，缩桌后仍按整队入座。两种入口同时添加同一人，只占一个顺位。
paired=call("/event-rule-templates",host,dict(title="同桌协作杯",singleTable=False,
    regularGames=3,finalGames=3,finalKind="fixed_games",advanceTotals="16,8",
    teamMode="random",teamSize=2,teammatesTogether=True,advanceByTeamScore=True),201)
path=create(32,paired["id"],seatingMode="random")
initial=call(path,players[2])["schedule"]
assert [(r["players"],r["tableCount"],r["advancePlayers"]) for r in initial]==[(32,4,16),(16,2,8),(8,1,None)]
assert initial[0]["state"]=="signup" and initial[-1]["finalRound"] and not any(r["published"] for r in initial)
assert not initial[1]["startsAt"] and initial[2]["gameLimit"]==3
enroll(path,24)
d=expire(path)
assert d["schedule"][0]["state"]=="blocked" and d["schedule"][0]["players"]==32
confirm(path,d)
before=call(path,host)
stage=before["schedule"][0]
assert stage["state"]=="scheduled" and stage["players"]==24 and stage["tableCount"]==len(stage["desks"])==3
assert stage["advancePlayers"]==16 and stage["perTable"] is None
assert before["event"]["teammatesTogether"] and len(before["tables"])==3
for table in before["tables"]:
    names=[seat["teamName"] for seat in table["seats"]]
    assert len(names)==8 and len(set(names))==4 and all(names.count(n)==2 for n in names)
    assert sum(seat["captain"] for seat in table["seats"])==1
target=dict(playerId=call("/me",players[24])["id"],gameId=name(24))
with ThreadPoolExecutor(2) as workers:
    a=workers.submit(call,path+"/reserve-registration",players[24],{})
    b=workers.submit(call,"/admin"+path+"/reserves",admin,target,(204,409),base=admin_api)
    assert a.result()["status"]=="waitlisted" and b.result() in (204,409)
for i in range(25,29):
    call(path+"/reserve-registration",players[i],{})
queued=call(path,host)
assert queued["event"]["waiting"]==5 and queued["tables"]==before["tables"]
assert [r["displayName"] for r in queued["registrants"] if r["status"]=="waitlisted"]==[name(i) for i in range(24,29)]
captain=next(s for s in before["tables"][2]["seats"] if s["captain"])
withdraw(path,players[int(captain["displayName"].split("#")[0][len(prefix):])])
after=call(path,players[24])
assert after["schedule"]==before["schedule"]
assert after["myRegistration"]=="confirmed" and (after["event"]["confirmed"],after["event"]["waiting"])==(24,4)
promoted=next(s for s in after["tables"][2]["seats"] if s["displayName"]==name(24))
assert promoted["replacement"] and promoted["captain"] and promoted["teamName"]==captain["teamName"]
assert promoted["number"]==captain["number"] and after["tables"][:2]==before["tables"][:2]
assert [r["displayName"] for r in after["registrants"] if r["status"]=="waitlisted"]==[name(i) for i in range(25,29)]
assert all(len(t["members"])==2 for t in after["teams"])
print("PASS: paired reduction, concurrent self/manager reserve, ordered 5 -> 4, team and captain seat inherited")

path=create()
enroll(path,24)
detail=expire(path)
assert detail["cutoffPlan"]["players"]==24 and detail["cutoffPlan"]["toWaitlist"]==[]
withdraw(path,players[7])
confirm(path,detail,expected=409)
d=call(path,host)
assert d["cutoffPlan"]["issue"] and not d["cutoffPlan"].get("snapshot")
extension=dict(expectedVersion=d["editVersion"],signupClosesAt=later(40))
call(path+"/extend-signup",players[4],extension,403)
call(path+"/extend-signup",host,dict(extension,signupClosesAt=later(180)),400)
call(path+"/extend-signup",host,extension,204)
call(path+"/reserve-registration",players[30],{},409)
assert call(path,host)["event"]["status"]=="registration_open"
for i in [7]+list(range(24,32)):
    call(path+"/registration",players[i],{})
filled=expire(path,"drawn")
assert len(filled["tables"])==4 and filled["event"]["confirmed"]==32
assert filled["event"]["startsAt"]==d["event"]["startsAt"]
print("PASS: stale roster rejected, impossible qualification blocked, extension and full automatic redraw")

path=create(16,1)
enroll(path,7)
assert expire(path)["cutoffPlan"]["issue"]
path=create(16,1)
enroll(path,8)
detail=expire(path)
assert detail["cutoffPlan"]["tables"]==1 and detail["cutoffPlan"]["players"]==8
ad=call("/admin"+path,admin,base=admin_api)["detail"]
confirm("/admin"+path,ad,admin,base=admin_api)
assert len(call(path,host)["tables"])==1
print("PASS: fewer than 8 blocked, exact multiple requires confirmation, admin co-management")

path=create(32,free_rule,seatingMode="free")
call(path+"/registration",players[0],{"teamName":"未满队"})
for i in range(1,27,2):
    call(path+"/registration",players[i],{"teamName":"队"+str(i)})
    team=call(path,host)["teams"][-1]
    call(path+"/registration",players[i+1],{"teamId":team["id"]})
detail=expire(path)
assert detail["cutoffPlan"]["toWaitlist"]==[name(0),name(25),name(26)]
confirm(path,detail)
d=call(path,host)
assert len(d["teams"])==12 and all(len(t["members"])==2 for t in d["teams"])
assert len(d["seating"]["tables"])==3
assert call(path+"/reserve-registration",players[28],{})["status"]=="waitlisted"
print("PASS: free teams retained as complete pairs, free table selection, no team needed for reserves")

path=create(32,free_rule)
call(path+"/registration",players[0],{"teamName":"完整队"})
team=call(path,host)["teams"][0]
call(path+"/registration",players[1],{"teamId":team["id"]})
d=expire(path)
call(path+"/reserve-registration",players[2],{})
call(path+"/extend-signup",host,dict(expectedVersion=d["editVersion"],signupClosesAt=later(45)),204)
withdraw(path,players[1])
d=call(path,players[2])
assert d["myRegistration"]=="confirmed" and d["teams"][0]["id"]==team["id"]
assert len(d["teams"][0]["members"])==2 and d["event"]["waiting"]==0
print("PASS: a promoted reserve inherits the vacated team seat after reopening signup")

path=create(16,1)
enroll(path,12)
d=expire(path)
extension=dict(expectedVersion=d["editVersion"], signupClosesAt=later(45))
with ThreadPoolExecutor(2) as workers:
    reduced=workers.submit(confirm,path,d,host,(204,409))
    extended=workers.submit(call,path+"/extend-signup",host,extension,(204,409))
    assert sorted([reduced.result(),extended.result()])==[204,409]
after=call(path,host)
ev=after["event"]
if reduced.result()==204:
    assert (ev["status"],ev["capacity"],ev["confirmed"],ev["waiting"])==("drawn",8,8,4)
    assert len(after["tables"])==1
else:
    assert (ev["status"],ev["capacity"],ev["confirmed"],ev["waiting"])==("registration_open",16,12,0)
    assert not after["tables"]
print("PASS: concurrent extension and reduction leave one consistent decision")

path=create(16,1)
enroll(path,8)
search=path+"/reserve-candidates?q="
add=path+"/reserves"
target={"playerId":call("/me",players[9])["id"],"gameId":name(9)}
call(search+prefix,host,expected=409)
call(add,host,target,409)
d=expire(path)
assert d["canAddReserve"] and not call(path,players[1])["canAddReserve"]
call(search+prefix,players[1],expected=403)
call(add,players[1],target,403)
call(search+"%20",host,expected=400)
assert not call(search+"%25",host)
assert not call(search+quote(name(1)),host)
assert call(search+quote(name(9).upper()),host)==[target]
assert call("/admin"+search+quote(name(9)),admin,base=admin_api)==[target]
choices=call(search+prefix,host)
assert len(choices)==12 and all(row["gameId"] not in [name(i) for i in range(8)] for row in choices)
call(add,host,dict(target,gameId=name(11)),409)
call(add,host,dict(target,playerId=call("/me",host)["id"],gameId=name(0)),409)
with ThreadPoolExecutor(2) as workers:
    a=workers.submit(call,add,host,target,(204,409))
    b=workers.submit(call,"/admin"+add,admin,target,(204,409),base=admin_api)
    assert sorted([a.result(),b.result()])==[204,409]
assert call(path,players[9])["myRegistration"]=="waitlisted"
assert not call(search+quote(name(9)),host)
assert sql(f"SELECT COUNT(*) FROM audit_events WHERE event_id={int(path.split('/')[-1])} AND action='event.reserve_added'")=="1"
confirm(path,d)
seats=call(path,host)["tables"]
first=seats[0]["seats"][0]
withdraw(path,players[int(first["displayName"].split("#")[0][len(prefix):])])
assert call(path,players[9])["myRegistration"]=="confirmed"
assert not call(search+quote(first["displayName"]),host)
call(add,host,dict(playerId=first["playerId"],gameId=first["displayName"]),409)
sql("UPDATE events SET starts_at=signup_closes_at+INTERVAL 1 MICROSECOND WHERE id="+str(int(path.split("/")[-1])))
invite=path+"/reserve-invitations"
call(invite,host,dict(gameId=name(10)),204)
before=call(path,host)["tables"]
row=call(search+quote(name(10)),host)[0]
call("/admin"+add,admin,row,204,base=admin_api)
mine=next(inv for inv in call("/events/reserve-invitations/mine",players[10]) if inv["eventId"]==path.split("/")[-1])
assert mine["status"]=="added" and not mine["available"]
call(invite+"/mine",players[10],{"accept":True},409,method="PUT")
assert call(path,host)["tables"]==before and call(path,host)["event"]["waiting"]==1
withdraw(path,players[10])
assert call(path,host)["event"]["waiting"]==0
print("PASS: manager-only search, exact ID check, concurrent direct addition, seat promotion, legacy invite and withdrawal")
