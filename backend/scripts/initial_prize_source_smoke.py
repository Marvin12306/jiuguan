"""Regression for the initial prize source chosen when an event is created.

Run only against an isolated, writable test database with the player and admin
surfaces started. Needs a mysql client able to reach the same database to grant
the administrator flag: set JIUGUAN_TEST_MYSQL_HOST for a TCP connection, or
JIUGUAN_TEST_SOCKET for a local socket.
"""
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
prefix = "src" + uuid.uuid4().hex[:8]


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
    creds = {"username": prefix+suffix, "password": "local-initial-prize-password"}
    profile = call("/auth/register", "POST", {**creds, "gameId": creds["username"]+"#1234"}, status=201)
    return profile, creds, call("/auth/login", "POST", creds)["token"]


def mysql_command(statement):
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


def create_event(owner, title, amount, source=None, sponsor=None, status=201, extra=None):
    now = datetime.now(timezone.utc)
    body = {"title": title, "capacity": 8, "templateId": 1, "instructions": "初始奖金来源回归",
            "signupClosesAt": (now+timedelta(hours=1)).isoformat(),
            "startsAt": (now+timedelta(hours=2)).isoformat(), "initialFen": amount}
    if source is not None:
        body["initialPrizeSource"] = source
    if sponsor is not None:
        body["initialSponsor"] = sponsor
    if extra:
        body.update(extra)
    if isinstance(status, tuple):
        return call("/events", "POST", body, owner, status)
    if status == 201:
        return call("/events", "POST", body, owner, 201)["event"]["id"]
    call("/events", "POST", body, owner, status)
    return None


def sources(event):
    return call(f"/events/{event}/prize-sources", token=host)


_, _, donor = create_user("donor")
admin_user, credentials, _ = create_user("operator")
_, _, host = create_user("host")
_, _, other = create_user("other")
subprocess.run(mysql_command(
    f"UPDATE app_users SET is_platform_admin=1 WHERE id={int(admin_user['id'])}"), check=True)
operator = call("/auth/login", "POST", credentials, api=admin)["token"]
# 会话绑定端：运营在玩家端发赛事要另拿一张玩家端令牌。
operator_player = call("/auth/login", "POST", credentials)["token"]
admin_path = "/admin/prize-pool"

# 不传来源时沿用主办方承诺，赞助商名称为空。
plain = create_event(host, "默认来源赛事", 2000)
assert sources(plain) == {"initialFen": 2000, "additionalFen": 0, "communityFen": 0,
                          "initialSponsor": None, "pendingFen": 0}
assert call(f"/events/{plain}/sponsors", token=host)[0]["name"] == prefix+"host#1234"
assert call(f"/events/{plain}", token=host)["event"]["poolFen"] == 2000

# 标注赞助商：名称展示在奖金来源和赞助列表里，金额立即计入奖池。
sponsored = create_event(host, "标注赞助商赛事", 3000, "sponsor", "  炉石翼骁  ")
assert sources(sponsored)["initialSponsor"] == "炉石翼骁"
assert call(f"/events/{sponsored}/sponsors", token=host)[0]["name"] == "炉石翼骁"
assert call(f"/events/{sponsored}", token=host)["event"]["poolFen"] == 3000

# 选赞助商却不填名称、来源写错，都被拒绝，且不会留下赛事。
before = len(call("/events", token=host))
create_event(host, "缺赞助商名称", 1000, "sponsor", "   ", status=400)
create_event(host, "未知来源", 1000, "wallet", status=400)
create_event(host, "来源无效金额", 0, "wallet", status=400)
assert len(call("/events", token=host)) == before

# 金额为零时不记任何来源，也不产生申请。
free = create_event(host, "无奖金赛事", 0, "pool")
assert sources(free) == {"initialFen": 0, "additionalFen": 0, "communityFen": 0,
                         "initialSponsor": None, "pendingFen": 0}
assert call(admin_path, token=operator, api=admin)["requests"] == []

# 公共池没有余额：主办方申请可以被受理，但确认时因余额不足失败，申请保持待处理。
starved = create_event(host, "余额不足赛事", 1000, "pool")
starved_request = call(admin_path, token=operator, api=admin)["requests"][0]
assert starved_request["eventId"] == starved and starved_request["amountFen"] == 1000
assert sources(starved)["pendingFen"] == 1000 and sources(starved)["communityFen"] == 0
call(f"/admin/prize-pool/requests/{starved_request['id']}/approve", "POST", token=operator, status=409, api=admin)
assert call(admin_path, token=operator, api=admin)["requests"][0]["id"] == starved_request["id"]
assert sources(starved)["pendingFen"] == 1000

# 赞助到账后确认：按到账先后扣款，金额进入赛事奖池，重复确认不再扣第二笔。
donation = {"amountFen": 50000, "anonymous": False, "note": "来源回归", "requestKey": "register"}
call("/prize-pool/sponsors", "POST", donation, donor, 204)
donation_id = call(admin_path, token=operator, api=admin)["donations"][0]["id"]
call(f"{admin_path}/sponsors/{donation_id}/confirm", "POST", token=operator, status=204, api=admin)
request_path = f"/admin/prize-pool/requests/{starved_request['id']}"
call(request_path + "/approve", "POST", token=host, status=404, api=player)
for _ in range(2):
    call(request_path + "/approve", "POST", token=operator, status=(204, 409), api=admin)
assert sources(starved) == {"initialFen": 0, "additionalFen": 0, "communityFen": 1000,
                            "initialSponsor": None, "pendingFen": 0}
assert call(f"/events/{starved}", token=host)["event"]["poolFen"] == 1000
assert call(admin_path, token=operator, api=admin)["requests"] == []
assert call("/prize-pool", token=host)["availableFen"] == 49000

# 普通主办方不能直接划拨，运营可以。运营创建时立即划拨，不产生申请。
call(f"{admin_path}/sponsors/{donation_id}/allocations", "POST",
     {"eventId": starved, "amountFen": 100, "requestKey": "host-try"}, host, 404, player)
direct = create_event(operator_player, "运营直拨赛事", 20000, "pool")
assert sources(direct)["communityFen"] == 20000 and sources(direct)["pendingFen"] == 0
assert call(admin_path, token=operator, api=admin)["requests"] == []
assert call("/prize-pool", token=host)["availableFen"] == 29000

# 运营创建时余额不足，整个发布回滚：没有赛事，也没有划拨。
before = len(call("/events", token=host))
create_event(operator_player, "运营余额不足赛事", 40000, "pool", status=409)
assert len(call("/events", token=host)) == before
assert call("/prize-pool", token=host)["availableFen"] == 29000

# 并发：两笔 20000 同时抢 29000 的余额，只能成一笔，不会把余额扣成负数。
with ThreadPoolExecutor(max_workers=2) as executor:
    results = list(executor.map(lambda amount: create_event(operator_player, "并发赛事", amount, "pool", status=(201, 409)),
                                [20000, 20000]))
assert sorted(results) == [201, 409], results
assert call("/prize-pool", token=host)["availableFen"] == 9000

# 驳回不动奖金池；取消赛事时待处理申请自动关闭，已划拨的金额退回公共池。
rejected = create_event(host, "驳回赛事", 500, "pool")
rejected_request = call(admin_path, token=operator, api=admin)["requests"][0]
call(f"/admin/prize-pool/requests/{rejected_request['id']}/reject", "POST", token=operator, status=204, api=admin)
call(f"/admin/prize-pool/requests/{rejected_request['id']}/approve", "POST", token=operator, status=409, api=admin)
assert sources(rejected) == {"initialFen": 0, "additionalFen": 0, "communityFen": 0,
                             "initialSponsor": None, "pendingFen": 0}
assert call("/prize-pool", token=host)["availableFen"] == 9000

cancelled = create_event(host, "取消赛事", 300, "pool")
call(f"/events/{cancelled}/cancel", "POST", {"reason": "来源回归取消"}, host, 204)
assert call(admin_path, token=operator, api=admin)["requests"] == []
assert sources(cancelled)["pendingFen"] == 0
refunded = create_event(operator_player, "取消退回赛事", 700, "pool")
call(f"/admin/events/{refunded}/cancel", "POST", {"reason": "来源回归退回"}, operator, 204, api=admin)
assert sources(refunded)["communityFen"] == 0
assert call("/prize-pool", token=host)["availableFen"] == 9000

print("PASS: initial prize source defaults, sponsor label, pool requests, approval, rejection, "
      "insufficient balance rollback, concurrent allocation and cancellation")

# 已有余额 9000，新到账 50000。手动和自动划拨不应同时成功。
call("/prize-pool/sponsors","POST",donation,other,204)
pending_id = next(d["id"] for d in call(admin_path,token=operator,api=admin)["donations"] if not d["confirmed"])
pending_path = admin_path+"/sponsors/"+pending_id
def confirm_and_allocate():
    call(pending_path+"/confirm","POST",token=operator,status=204,api=admin)
    return call(pending_path+"/allocations","POST",
                {"eventId":plain,"amountFen":45000,"requestKey":"manual"},operator,(204,409),admin)
with ThreadPoolExecutor(max_workers=2) as executor:
    manual=executor.submit(confirm_and_allocate)
    auto=executor.submit(create_event,operator_player,"混合并发",45000,"pool",status=(201,409))
    assert sorted([manual.result(),auto.result()]) in ([201,409],[204,409])
assert call("/prize-pool",token=host)["availableFen"]==14000
for user in [host,operator_player]:
    call("/prize-pool/sponsors","POST",donation,user,204)
    did=next(d["id"] for d in call(admin_path,token=operator,api=admin)["donations"] if not d["confirmed"])
    call(f"{admin_path}/sponsors/{did}/confirm","POST",token=operator,status=204,api=admin)
board=call("/prize-pool",token=host)["leaderboard"]
assert [row["place"] for row in board]==[1,2,3,4]
for place,user in enumerate([donor,other,host,operator_player],1):
    assert call("/me/achievements",token=user).get("sponsorPlace")== (place if place<=3 else None)
print("PASS: mixed allocation conservation and sponsor tie order")
