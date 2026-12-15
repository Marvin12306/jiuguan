"""Regression for the public prize pool. Run only against a fresh local test database."""
import json
import os
import subprocess
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from urllib.error import HTTPError
from urllib.parse import urlparse
from urllib.request import Request, urlopen

player = os.environ["JIUGUAN_API"]
admin = os.environ["JIUGUAN_ADMIN_API"]
assert all(urlparse(api).hostname == "127.0.0.1" for api in [player, admin])
prefix = "pool" + uuid.uuid4().hex[:8]


def call(route, method="GET", body=None, token=None, status=200, api=player):
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = "Bearer " + token
    request = Request(api + route, headers=headers, method=method,
                      data=json.dumps(body).encode() if body is not None else None)
    try:
        response = urlopen(request, timeout=10)
    except HTTPError as error:
        response = error
    with response:
        raw = response.read()
        allowed = status if isinstance(status, tuple) else (status,)
        assert response.code in allowed, (route, response.code, raw.decode())
        if isinstance(status, tuple):
            return response.code
        return json.loads(raw) if raw else None


def create_user(suffix):
    creds = {"username": prefix+suffix, "password": "local-prize-pool-password"}
    profile = call("/auth/register", "POST", {**creds,"gameId":creds["username"]+"#1234"}, status=201)
    return profile, creds, call("/auth/login", "POST", creds)["token"]


def create_event(title):
    now = datetime.now(timezone.utc)
    result = call("/events", "POST", {"title": title,"capacity":8,"templateId":1,
                  "instructions":"奖金池回归", "signupClosesAt":(now+timedelta(hours=1)).isoformat(),
                  "startsAt":(now+timedelta(hours=2)).isoformat(),"initialFen":1000}, owner, 201)
    return result["event"]["id"]


_, _, donor = create_user("donor")
admin_user, credentials, owner = create_user("operator")
subprocess.run(["mysql","--no-defaults","-uroot","--socket="+os.environ["JIUGUAN_TEST_SOCKET"],
                os.environ.get("JIUGUAN_TEST_DB_NAME","jiuguan"),
                "-e",f"UPDATE app_users SET is_platform_admin=1 WHERE id={int(admin_user['id'])}"],check=True)
operator = call("/auth/login", "POST", credentials, api=admin)["token"]
admin_path = "/admin/prize-pool"
call(admin_path, token=owner, status=401, api=admin)
call(admin_path, token=operator, status=404)
donation = {"amountFen":50000,"anonymous":True,"note":"仅运营可查的备注","requestKey":"register"}
call("/prize-pool/sponsors","POST",donation,status=401)
for _ in range(2):
    call("/prize-pool/sponsors","POST",donation,donor,204)
call("/prize-pool/sponsors","POST",{**donation,"amountFen":50001},donor,409)
assert call("/prize-pool",token=owner)["entries"] == []
assert call("/prize-pool",token=donor)["entries"][0]["kind"] == "registered"
initial = call(admin_path,token=operator,api=admin)
assert len(initial["donations"]) == 1 and initial["availableFen"] == 0
assert initial["statistics"]["pending"] == {"amountFen":50000,"count":1}
assert call("/prize-pool",token=owner)["statistics"]["pending"] is None
donation_id = initial["donations"][0]["id"]
donation_path = admin_path+"/sponsors/"+donation_id
event = create_event("公共池拨款赛事")
other = create_event("公共池并发赛事")
assert {row["id"] for row in call("/prize-pool",token=donor)["events"]} == {event, other}
call("/prize-pool",status=401)
alloc = {"eventId":event,"amountFen":30000,"requestKey":"initial"}
call(donation_path+"/allocations","POST",alloc,operator,409,admin)
for _ in range(2):
    call(donation_path+"/confirm","POST",token=operator,status=204,api=admin)
public = call("/prize-pool",token=owner)
assert public["availableFen"] == 50000 and public["entries"][0]["name"] == "匿名赞助"
assert public["entries"][0]["note"] is None and public["entries"][0]["operator"] is None

with ThreadPoolExecutor(max_workers=2) as executor:
    results = list(executor.map(lambda item: call(donation_path+"/allocations","POST",item,operator,(204,409),admin),
                                [alloc, {**alloc,"eventId":other,"requestKey":"concurrent"}]))
assert sorted(results) == [204,409], results
winner = event if results[0] == 204 else other
winning_request = alloc if results[0] == 204 else {**alloc,"eventId":other,"requestKey":"concurrent"}
call(donation_path+"/allocations","POST",winning_request,operator,204,admin)
call(donation_path+"/allocations","POST",{**winning_request,"amountFen":29999},operator,409,admin)
assert call("/prize-pool",token=owner)["availableFen"] == 20000
assert call("/prize-pool",token=owner)["statistics"] == {
    "confirmedCount":1,"allocatedFen":30000,"supportedEvents":1,"returnedFen":0,"pending":None}
event_path = "/events/"+winner
sponsor = {"requestKey":"event-sponsor","amountFen":500,"anonymous":False}
call(event_path+"/sponsors","POST",sponsor,donor,204)
assert call("/prize-pool",token=owner)["availableFen"] == 20000
sponsor_id = next(item["id"] for item in call(event_path+"/sponsors",token=owner) if item["status"]=="pending")
call(event_path+"/sponsors/"+sponsor_id+"/confirm","POST",token=owner,status=204)
assert call(event_path+"/prize-sources",token=owner) == {"initialFen":1000,"additionalFen":500,"communityFen":30000,
                                            "initialSponsor":None,"pendingFen":0}
assert call(event_path,token=owner)["event"]["poolFen"] == 31500
call(event_path+"/rewards","POST",{"rank":1,"kind":"cash","amountFen":31500},owner,204)
call(event_path+"/rewards/lock","POST",token=owner,status=204)
assert {row["id"] for row in call("/prize-pool",token=donor)["events"]} == ({event, other} - {winner})
call(donation_path+"/allocations","POST",{**winning_request,"requestKey":"locked","amountFen":1},operator,409,admin)
for _ in range(2):
    call("/admin/events/"+winner+"/cancel","POST",{"reason":"测试取消退回"},operator,204,admin)
assert call("/prize-pool",token=owner)["availableFen"] == 50000
assert call(event_path+"/prize-sources",token=owner)["communityFen"] == 0
assert call(event_path,token=owner)["event"]["poolFen"] == 1500

remaining = other if winner == event else event
call(donation_path+"/allocations","POST",{"eventId":remaining,"amountFen":10000,"requestKey":"reuse"},operator,204,admin)
call("/events/"+remaining+"/cancel","POST",{"reason":"主办方取消"},owner,204)
public = call("/prize-pool",token=owner)
assert public["availableFen"] == 50000
assert public["statistics"] == {
    "confirmedCount":1,"allocatedFen":0,"supportedEvents":0,"returnedFen":40000,"pending":None}
assert sorted(row["kind"] for row in public["entries"]) == ["allocated","allocated","confirmed","returned","returned"]
private = call(admin_path,token=operator,api=admin)
assert any(row["note"] == donation["note"] for row in private["entries"])
assert {row["note"] for row in private["entries"] if row["kind"]=="returned"} == {"测试取消退回","主办方取消"}
print("PASS: public pool registration, privacy, confirmation, parallel allocation, reward lock, and both cancellation paths")
