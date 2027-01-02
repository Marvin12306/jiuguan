"""Disposable localhost only. Set OPS_DB to the fresh jiuguan_ops_<timestamp> schema behind both services."""
import json
import os
import time
import uuid
from datetime import datetime, timedelta, timezone
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from action_snapshot import action_path

base = os.getenv("JIUGUAN_API", "http://127.0.0.1:48363/api/v1")
prefix = "review" + uuid.uuid4().hex[:6]
password = "local-review-password"


def call(path, method="GET", body=None, token=None, expected=200):
    path = action_path(path, method, lambda url: call(url, token=token))
    if path.endswith("/recruitment") and method=="PUT" and "carVersion" not in body:
        snapshot = call(path.split("/recruitment")[0], token=token)
        body = {**body,"roundId":snapshot["currentRound"]["id"],"carVersion":snapshot["carVersion"]}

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
    call("/auth/register", "POST", {**data, "gameId": username + "#2026"}, expected=201)
    return username, call("/auth/login", "POST", data)["token"]


import subprocess
import re
db=os.environ['OPS_DB']
assert re.fullmatch(r'jiuguan_ops_[0-9]+',db)
socket=os.getenv('JIUGUAN_TEST_SOCKET')
mysql=['mysql','--no-defaults','--socket='+socket if socket else '-h127.0.0.1','-uroot']
def sql(s):
    return subprocess.check_output(mysql+['-Ns',db,'-e',s],text=True).strip()
player_url=os.getenv('JIUGUAN_API','http://127.0.0.1:48571/api/v1')
admin_url=os.getenv('JIUGUAN_ADMIN_API','http://127.0.0.1:48572/api/v1')
assert all(re.fullmatch(r'http://127\.0\.0\.1:[0-9]+/api/v1',url) for url in (player_url,admin_url))
base=player_url
assert sql('select count(*) from app_users')=='0'
host,h=player('host')
admin,_=player('admin')
ts=dict(player('p'+str(i)) for i in range(19))
sql(f"UPDATE app_users SET is_platform_admin=1 WHERE game_id='{admin}#2026'")
base=admin_url
a=call('/auth/login','POST',dict(username=admin,password=password))['token']
with open(os.path.join(os.path.dirname(__file__), "initial_season_s1.sql")) as init:
    subprocess.run(mysql+[db],stdin=init,check=True)
season=sql("SELECT active_season_id FROM community_season_clock WHERE id=1")
call('/admin/crown/'+season,'POST',{},a,204)
base=player_url
deadline=datetime.now(timezone.utc)+timedelta(seconds=4)
e=call('/events','POST',dict(title='本地 · 全场积分杯',capacity=19,templateId=int(sql("SELECT id FROM event_rule_templates WHERE code='flexible_16_8'")),instructions='19进16，16进8',signupClosesAt=deadline.isoformat(),startsAt=(deadline+timedelta(seconds=1)).isoformat(),initialFen=0),h,201)
p='/events/'+e['event']['id']
op='/operations'+p
for token in ts.values():call(p+'/registration','POST',None,token)
for _ in range(45):
    desks=call(p+'/scores',token=h)['desks']
    if desks and all(d['open'] for d in desks):break
    time.sleep(.3)
def panel():return call(op,token=h)
def change(act,q=0,expected=200):
    z=panel()
    call(op,'POST',dict(draw=z['stage']['draw'],snapshot=z['snapshot'],action=act,reason='测试',quota=q),h,expected)
print(host,admin,p)
call(op,token=token,expected=403)
assert [x['size'] for x in panel()['desks']]==[7,6,6]
change('review')
def fill():
    for n in [1,2]:
        for d in call(p+'/scores',token=h)['desks']:
            g=p+'/scores/desks/'+d['id']+'/games/'+str(n)
            for i,s in enumerate(d['seats']):
                call(g+'/seats/'+s['id'],'PUT',dict(rank=(i+n-1)%len(d['seats'])+1,version=0),h,204)
            call(g+'/confirm','POST',None,h,204)
fill()
assert panel()['stage']['due']
base=admin_url
cp='/admin/corrections'+p
rows=call(cp,token=a)
swap=dict(first=rows[0],second=rows[1],reason='模拟纠错')
call(cp,'POST',swap,a)
call(cp,'POST',swap,a,409)
call('/admin/deliveries',token=a)
base=player_url
change('publish')
assert len(panel()['active'])==16
assert panel()['quotaLimits']==dict(min=9,max=18,issue='')
change('quota',8,409)
change('retain',16,409)
assert len(panel()['active'])==16
change('quota',12)
assert len(panel()['active'])==12
before=panel()['active']
change('retain',16)
assert set(before).issubset(panel()['active'])
assert len(panel()['active'])==16
change('optIn')
z=panel()
who=ts[z['reserves'][0]['name'].split('#')[0]]
call(op+'/reserve','POST',dict(draw=z['stage']['draw'],decision='ready'),who)
assert panel()['reserves'][0]['decision']=='ready'
assert panel()['quotaLimits']['issue']
change('quota',12,409)
fill()
assert len(panel()['active'])==8
z=panel()
change('optIn')
call(op,'POST',dict(action='optIn',draw=z['stage']['draw'],snapshot=z['snapshot'],quota=0,reason='过期请求'),h,409)
desk=call(p+'/scores',token=h)['desks'][0]
replace=p+'/scores/desks/'+desk['id']+'/seats/'+desk['seats'][1]['id']+'/replace'
call(replace,'POST',token=h,expected=409)
for i,row in enumerate(z['reserves'][:2]):
    who=ts[row['name'].split('#')[0]]
    call(op+'/reserve','POST',dict(draw=z['stage']['draw'],decision='ready' if i else 'declined'),who)
assert call(replace,'POST',token=h)['replacementName']==z['reserves'][1]['name']
assert len(set(panel()['active']))==8
print('19→16→12→16→8 + reserve opt-in and fallback OK')
source,st=player('wx')
target,tt=player('web')
captain=st
members=[player("m"+str(i)) for i in range(7)]
car = call("/cars", "POST", {"title": prefix + " 车队", "capacity": 8,
                             "startsAt": datetime.now(timezone.utc).isoformat()}, captain, 201)
car_path = "/cars/" + car["car"]["id"]
call(car_path + "/join", "POST", None, members[0][1], 204)
for _, token in members[1:]:
    call(car_path + "/join", "POST", None, token, 204)
call(car_path + "/recruitment", "PUT", {"locked": True}, captain, 204)
round_path = car_path + "/rounds/" + car["currentRound"]["id"]
scores = call(car_path, token=captain)["scores"]
for rank, score in enumerate(scores, 1):
    call(round_path + "/players/" + score["playerId"], "PUT",
         {"rank": rank, "version": score["version"]}, captain, 204)
call(round_path + "/confirm", "POST", None, captain, 200)
call(round_path + "/disband","POST",None,captain,204)


base=admin_url
cp='/admin/corrections'+car_path
rows=call(cp,token=a)
call(cp,'POST',dict(first=rows[0],second=rows[1],reason='测试'),a)
base=player_url
sid=sql(f"SELECT id FROM app_users WHERE game_id='{source}#2026'")
tid=sql(f"SELECT id FROM app_users WHERE game_id='{target}#2026'")
sql(f"DELETE FROM web_credentials WHERE user_id={sid}; UPDATE auth_identities SET provider='wechat_mini',provider_scope='demo' WHERE user_id={sid}")
prior=sql(f"SELECT state_json FROM crown_progress WHERE user_id={sid}")
assert prior
form=dict(source=sid,target=tid,reason='本人同意')
base=admin_url
url='/admin/account-merge'
form['preview']=call(url,'POST',form,a)['preview']
call(url,'POST',form,a,409)
base=player_url
for t in [st,tt]:
    call('/me/merge-consent','POST',dict(source=source+'#2026',target=target+'#2026',cancel=False),t)
base=admin_url
call(url,'POST',form,a)
assert sql(f"SELECT COUNT(*) FROM auth_identities WHERE user_id={tid}")=='2'
assert sql(f"SELECT COUNT(*) FROM car_round_players WHERE user_id={tid}")=='1'
assert sql(f"SELECT state_json FROM crown_progress WHERE user_id={tid}")==prior
assert sql(f"SELECT COUNT(*) FROM crown_progress WHERE user_id={sid}")=="0"
assert sql(f"SELECT COUNT(*) FROM crown_game_place p JOIN crown_game g USING(season_id,seq,revision) WHERE p.user_id={tid}")=="1"
print('merge + car score + crown replay OK')
sql("INSERT INTO event_wechat_reminders(event_id,user_id,app_id,template_id,state,updated_at) VALUES(1,1,'test','test','sending',UTC_TIMESTAMP(6)-INTERVAL 11 MINUTE)")
for _ in range(35):
    rows=call('/admin/deliveries?user=1',token=a)
    if any(x['uncertain'] and x['state']=='failed' for x in rows):break
    time.sleep(1)
else: raise AssertionError('stale send not recovered')
print('stale send recovery OK')
