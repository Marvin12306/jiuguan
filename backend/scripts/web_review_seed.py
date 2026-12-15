"""Seed a disposable backend with the data the web review screenshots need."""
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


captain_name, captain = player("captain")
members = [player("m" + str(index)) for index in range(1, 8)]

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

deadline = datetime.now(timezone.utc) + timedelta(seconds=2)
event = call("/events", "POST", {
    "title": prefix + " 智能轮换杯", "capacity": 8, "templateId": 1,
    "instructions": "网页评审演示赛事",
    "signupClosesAt": deadline.isoformat(),
    "startsAt": (deadline + timedelta(seconds=1)).isoformat(),
    "initialFen": 0,
}, captain, 201)
event_path = "/events/" + event["event"]["id"]
for _, token in members:
    call(event_path + "/registration", "POST", None, token)
extra_name, extra = player("extra")
call(event_path + "/registration", "POST", None, extra)

board = {}
for _ in range(80):
    board = call(event_path + "/scores", token=captain)
    if board.get("desks") and any(seat["editable"] for desk in board["desks"] for seat in desk["seats"]):
        break
    time.sleep(0.25)
assert board.get("desks"), "event never drew tables"
editable=[(desk["id"],seat["id"],seat["name"]) for desk in board["desks"] for seat in desk["seats"] if seat["editable"]]
assert editable, "no editable seat for the host"

print(json.dumps({
    "base": base,
    "captain": captain,
    "captainName": captain_name,
    "eventId": event["event"]["id"],
    "eventPath": event_path,
    "carId": car["car"]["id"],
    "password": password,
    "prefix": prefix,
}, ensure_ascii=False))
