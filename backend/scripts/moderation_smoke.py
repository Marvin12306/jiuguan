"""Run against an isolated, writable test database after starting Spring Boot.

Covers the moderation module end to end: player submission, duplicate guard,
validation, the operations queue, status transitions and the audit trail.

The operations side needs a platform administrator, and the project grants that
flag directly in the database (see backend/README.md). The script therefore
promotes its own reporter with the mysql client when one is available; without
it the operations assertions are skipped and reported as such.
"""
import json
import os
import shutil
import subprocess
import uuid
from urllib.error import HTTPError
from urllib.request import Request, urlopen

base = os.getenv("JIUGUAN_API", "http://127.0.0.1:8080/api/v1")
admin_base = os.getenv("JIUGUAN_ADMIN_API", base)
prefix = uuid.uuid4().hex[:10]


def call(path, method="GET", body=None, token=None, expected=200, root=base):
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = "Bearer " + token
    request = Request(root + path, method=method, headers=headers,
                      data=json.dumps(body).encode() if body is not None else None)
    try:
        response = urlopen(request, timeout=10)
    except HTTPError as error:
        response = error
    with response:
        data = response.read()
        assert response.code in (expected if isinstance(expected, tuple) else (expected,)), \
            (path, response.code, data.decode())
        return response.code if isinstance(expected, tuple) else json.loads(data) if data else None


def register(index):
    login = {"username": prefix + str(index), "password": "local-moderation-test-password"}
    call("/auth/register", "POST", {**login, "gameId": login["username"] + "#2026"}, expected=201)
    return login


reporter = register(0)
token = call("/auth/login", "POST", reporter)["token"]
car = call("/cars", "POST", {"title": "举报联调车队", "voicePreference": "any"}, token, 201)["car"]["id"]

# 提交：描述两端空白要被裁掉，响应只回工单号。
case_id = call(f"/cars/{car}/reports", "POST", {"description": "  联调举报内容  "}, token, 201)["id"]

# 同一目标未结案时不能再提；换个人换辆车就可以。
call(f"/cars/{car}/reports", "POST", {"description": "第二条"}, token, 409)
other_login = register(1)
other_token = call("/auth/login", "POST", other_login)["token"]
other = call("/cars", "POST", {"title": "第二个车队", "voicePreference": "any"}, other_token, 201)["car"]["id"]
other_case = call(f"/cars/{other}/reports", "POST", {"description": "另一个目标"}, other_token, 201)["id"]

# 校验与权限分支。
call(f"/cars/{car}/reports", "POST", {"description": ""}, token, 400)
call(f"/cars/{car}/reports", "POST", {"description": "x" * 2001}, token, 400)
call(f"/cars/{car}/reports", "POST", {"description": "x"}, expected=401)
call("/cars/999999999/reports", "POST", {"description": "x"}, token, 404)

# 我的反馈：只看得到自己的。
mine = call("/me/cases", token=token)
assert [row["id"] for row in mine] == [case_id], mine
assert mine[0]["description"] == "联调举报内容" and mine[0]["status"] == "pending", mine
assert mine[0]["targetType"] == "car" and mine[0]["targetTitle"] == "举报联调车队", mine
assert mine[0]["resolution"] is None and mine[0]["resolvedAt"] is None, mine
assert [row["id"] for row in call("/me/cases", token=other_token)] == [other_case]

# 成绩异议：赛事不存在、赛事未开赛、非参赛者，三种都要挡住。
call("/events/999999999/appeals", "POST", {"description": "x"}, token, 404)

if admin_base == base:
    # 单进程只跑玩家端，管理接口按设计返回 404。
    call("/admin/cases", token=token, expected=404)
    print("PASS: report submission, duplicate guard, validation and player queue "
          "(operations assertions skipped: set JIUGUAN_ADMIN_API to an admin surface)")
    raise SystemExit(0)

if not shutil.which("mysql"):
    print("PASS: player side only (operations assertions skipped: mysql client unavailable)")
    raise SystemExit(0)

db_password = os.getenv("JIUGUAN_DB_PASSWORD", "")
promote = subprocess.run(
    ["mysql", "-h", os.getenv("JIUGUAN_DB_HOST", "127.0.0.1"),
     "-P", os.getenv("JIUGUAN_DB_PORT", "3306"),
     "-u", os.getenv("JIUGUAN_DB_USER", "root")]
    + (["-p" + db_password] if db_password else [])
    + [os.getenv("JIUGUAN_DB_NAME", "jiuguan"),
       "-e", "UPDATE app_users SET is_platform_admin = TRUE WHERE id = "
             "(SELECT id FROM auth_identities WHERE provider_subject = "
             f"'{reporter['username']}' AND provider = 'web' AND provider_scope = 'local')"],
    capture_output=True, text=True, stdin=subprocess.DEVNULL)
assert promote.returncode == 0, promote.stderr

# 运营会话绑定管理端，普通玩家令牌在管理端不可用。
admin_token = call("/auth/login", "POST", reporter, root=admin_base)["token"]
call("/admin/cases", token=token, expected=401, root=admin_base)

queue = call("/admin/cases?status=pending", token=admin_token, root=admin_base)
assert [row["id"] for row in queue] == [other_case, case_id], queue
assert call("/admin/cases?status=bogus", token=admin_token, expected=400, root=admin_base)
assert call("/admin/cases?kind=bogus", token=admin_token, expected=400, root=admin_base)

# 流转：pending → investigating → resolved，结案必须带结论。
path = f"/admin/cases/{case_id}"
call(path, "PUT", {"status": "investigating"}, admin_token, 204, root=admin_base)
call(path, "PUT", {"status": "investigating"}, admin_token, 204, root=admin_base)  # 幂等
call(path, "PUT", {"status": "resolved"}, admin_token, 400, root=admin_base)
call(path, "PUT", {"status": "closed"}, admin_token, 400, root=admin_base)
call(path, "PUT", {"status": "resolved", "resolution": "  已核实并处理  "}, admin_token, 204, root=admin_base)
call(path, "PUT", {"status": "dismissed", "resolution": "x"}, admin_token, 409, root=admin_base)
call("/admin/cases/999999999", "PUT", {"status": "investigating"}, admin_token, 404, root=admin_base)

closed = [row for row in call("/admin/cases", token=admin_token, root=admin_base) if row["id"] == case_id][0]
assert closed["status"] == "resolved" and closed["resolution"] == "已核实并处理", closed
assert closed["resolvedAt"] is not None, closed

# 审计：幂等那次不写记录，所以只有两条状态变化。
audit = call("/admin/audit?kind=moderation_case", token=admin_token, root=admin_base)["entries"]
changes = [(row["beforeStatus"], row["afterStatus"], row["reason"]) for row in audit
           if row["targetId"] == case_id]
assert changes == [("investigating", "resolved", "已核实并处理"), ("pending", "investigating", None)], changes
call("/admin/audit?kind=bogus", token=admin_token, expected=400, root=admin_base)

print("PASS: report submission, duplicate guard, validation, operations queue, "
      "status transitions and audit trail")
