"""Local MySQL integration test. Requires distinct V29 and current jars and a fresh test schema."""
import json
import os
import subprocess
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path
from threading import Barrier
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from action_snapshot import action_path

schema = os.environ["JIUGUAN_TEST_DB_NAME"]
assert schema.startswith("jg_achievement_")
socket = os.environ["JIUGUAN_TEST_SOCKET"]
mysql = ["mysql", "--no-defaults", "-uroot", "--socket="+socket, "-N", schema]
player_port, peer_port, admin_port = 48330, 48331, 48332
reference = "参考玩家#6543"
other_reference = "另一个参考#6500"


def sql(statement):
    return subprocess.check_output(mysql+["-e",statement], text=True).strip()


def request(path, method="GET", token=None, data=None, expected=200, *, port=player_port):
    path = action_path(path, method, lambda url: request(url, token=token, port=port))
    if path.endswith("/recruitment") and method=="PUT" and "carVersion" not in data:
        snapshot = request(path.split("/recruitment")[0], token=token)
        data = {**data,"roundId":snapshot["currentRound"]["id"],"carVersion":snapshot["carVersion"]}

    headers = {"Content-Type":"application/json"}
    if token:
        headers["Authorization"] = "Bearer "+token
    req = Request(f"http://127.0.0.1:{port}/api/v1"+path, None if data is None else json.dumps(data).encode(), headers, method=method)
    try:
        response = urlopen(req, timeout=12)
    except HTTPError as error:
        response = error
    with response:
        raw = response.read()
        allowed = expected if isinstance(expected, tuple) else (expected,)
        assert response.code in allowed, (method,path,response.code,raw.decode())
        if isinstance(expected,tuple):
            return response.code
        return json.loads(raw) if raw else None


def eventually(fn, timeout=12):
    deadline = time.monotonic()+timeout
    while time.monotonic()<deadline:
        value = fn()
        if value:
            return value
        time.sleep(.1)
    raise AssertionError("condition timed out")


def wait_ready(port, path="/cars", ready_status=(200, 401)):
    """旧版实例没有统一登录校验，匿名读 /cars 返回 200；新版一律返回 401。两种都算服务已就绪。"""
    ready = ready_status if isinstance(ready_status, tuple) else (ready_status,)
    try:
        return request(path,expected=ready+(502,503),port=port) in ready
    except (URLError, TimeoutError):
        return False


def stop():
    global app
    if app:
        app.terminate()
        app.wait(timeout=15)
        app = None


def launch(jar, game_id, port=player_port, surface="player", **properties):
    env = {**os.environ, "PORT":str(port),"JIUGUAN_SURFACE":surface,"JIUGUAN_AUTH_RATE_LIMIT_PER_MINUTE":"1000",
           "JIUGUAN_DRAW_INTERVAL_MS":"300","JIUGUAN_CAR_AUTO_CONFIRM_INTERVAL_MS":"300",
           "JIUGUAN_ACHIEVEMENT_RECONCILE_INTERVAL_MS":"300","JIUGUAN_BELOW_MAO_GAME_ID":game_id,
           **properties}
    return subprocess.Popen(["java","-jar",jar],env=env,stdout=log,stderr=subprocess.STDOUT)


def start(jar, game_id):
    global app
    stop()
    app = launch(jar, game_id)
    eventually(lambda: wait_ready(player_port), 25)


def interrupt_migration(car_path, round_path):
    holder = subprocess.Popen(mysql+["--unbuffered"],stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True)
    broken = None
    try:
        # Hold a metadata lock on the second trigger's table so the first DDL has committed.
        holder.stdin.write("START TRANSACTION; SELECT COUNT(*) FROM event_games;\n")
        holder.stdin.flush()
        assert holder.stdout.readline().strip()=="0"
        broken = launch(new, other_reference)
        def first_trigger_only():
            return sql("SELECT trigger_name FROM information_schema.triggers "
                       f"WHERE trigger_schema='{schema}' ORDER BY trigger_name") == "car_achievement_confirmation"
        eventually(first_trigger_only,25)
        def blocked_migration_connection():
            return sql(f"SELECT id FROM information_schema.processlist WHERE db='{schema}' "
                       "AND state='Waiting for table metadata lock' "
                       "AND info LIKE 'CREATE TRIGGER%event_achievement_confirmation%'")
        connection = int(eventually(blocked_migration_connection))
        legacy_confirm(car_path, round_path)
        broken.kill()
        assert broken.wait(timeout=10)==-9
        # MySQL may keep the killed client's statement and Flyway lock until the
        # blocked DDL returns. Close that server-side connection before retrying.
        if blocked_migration_connection() == str(connection):
            sql(f"KILL CONNECTION {connection}")
        assert first_trigger_only()
        assert sql("SELECT COUNT(*) FROM player_achievement_reconciliation WHERE pending_count=1")=="8"
        assert sql("SELECT COUNT(*) FROM flyway_schema_history WHERE version='30' AND success=1")=="0"

        # A handled database failure leaves a different Flyway history state. Exercise that path too.
        broken = launch(new, other_reference, JIUGUAN_DB_URL=
                        os.environ["JIUGUAN_DB_URL"]+"&sessionVariables=lock_wait_timeout=4")
        assert broken.wait(timeout=25)!=0
        assert first_trigger_only()
        assert sql("SELECT COUNT(*) FROM flyway_schema_history WHERE version='30' AND success=0")=="1"
    finally:
        if broken and broken.poll() is None:
            broken.kill()
            broken.wait(timeout=10)
        holder.stdin.close()
        holder.wait(timeout=6)


def login(index):
    return request("/auth/login","POST",data=credentials(index))["token"]


def credentials(index):
    return {"username":f"ach_test_{index}","password":"LocalAchievementRegression!"}


def car(ranks=range(1,9)):
    response = request("/cars","POST",tokens[0],{"title":"成就并发验收","capacity":8},201)
    path = "/cars/"+response["car"]["id"]
    round_path = path+"/rounds/"+response["currentRound"]["id"]
    for token in tokens[1:]:
        request(path+"/join","POST",token,expected=204)
    request(path+"/recruitment","PUT",tokens[0],{"locked":True},204)
    scores = request(path,token=tokens[0])["scores"]
    for index, pid in zip(ranks, players):
        version = next(row["version"] for row in scores if row["playerId"]==pid)
        request(round_path+"/players/"+pid,"PUT",tokens[0],{"rank":index,"version":version},204)
    return path,round_path


def legacy_confirm(path, round_path):
    car_id, round_id = int(path.rsplit("/",1)[1]), int(round_path.rsplit("/",1)[1])
    # Same game-state transition as a legacy writer, without achievement-service calls.
    sql(f"START TRANSACTION; UPDATE car_rounds SET status='confirmed',confirmed_at=UTC_TIMESTAMP(6),"
        f"confirmed_by={int(players[0])} WHERE id={round_id}; "
        f"UPDATE car_sessions SET status='disbanded',closed_at=UTC_TIMESTAMP(6) WHERE id={car_id}; COMMIT;")


def achievement(index, port=player_port):
    return request("/me/achievements",token=tokens[index],port=port)


def streak(index, kind):
    data = achievement(index)
    return data["streaks" if "streaks" in data else "casual"][kind]["current"]


app = peer = admin = None
old = os.environ["JIUGUAN_V29_JAR"]
new = os.environ["JIUGUAN_CURRENT_JAR"]
with tempfile.TemporaryDirectory(prefix="jg-ach-regression-") as output:
    log_path = Path(output)/"backend.log"
    with log_path.open("w") as log:
        try:
            start(old, reference)
            players = []
            tokens = []
            for i in range(8):
                game_id = (reference, other_reference)[i] if i<2 else f"成就联调{i}#{6543+i}"
                players.append(request("/auth/register","POST",data={**credentials(i),"gameId":game_id},expected=201)["id"])
                tokens.append(login(i))
            assert sql("SELECT COUNT(*) FROM player_achievement_reference_backfills")=="1"
            legacy_confirm(*car())
            assert streak(0,"wins")==0
            interrupted = car()
            stop()
            interrupt_migration(*interrupted)
            start(new,other_reference)
            assert sql("SELECT COUNT(*) FROM flyway_schema_history WHERE version='30' AND success=1")=="1"
            assert sql("SELECT COUNT(*) FROM flyway_schema_history WHERE version='30' AND success=0")=="0"
            assert sql("SELECT COUNT(*) FROM information_schema.triggers "
                       f"WHERE trigger_schema='{schema}' AND trigger_name IN "
                       "('car_achievement_confirmation','event_achievement_confirmation')")=="2"
            eventually(lambda: streak(0,"wins")==2 and streak(7,"eighths")==2)
            assert not achievement(1).get("belowMao") and achievement(2).get("belowMao")
            print("PASS: forced kill after first trigger and persisted Flyway failure both resume; legacy results counted once",flush=True)

            # Old and new services can still write the same database after V30.
            car_path, round_path = car()
            legacy_confirm(car_path, round_path)
            eventually(lambda: streak(0,"wins")==3 and streak(7,"eighths")==3)
            peer = launch(new, reference, peer_port)
            eventually(lambda: wait_ready(peer_port),25)
            assert not achievement(1,peer_port).get("belowMao")
            assert achievement(2)==achievement(2,peer_port)
            sql(f"UPDATE app_users SET is_platform_admin=1 WHERE id={int(players[0])}")
            admin = launch(new, reference, admin_port, "admin")
            eventually(lambda: wait_ready(admin_port, "/me", 401),25)
            admin_token = request("/auth/login","POST",data=credentials(0),port=admin_port)["token"]
            settings = "/admin/achievement-reference"
            assert request(settings,token=admin_token,port=admin_port)=={"gameId":other_reference}
            assert request(settings,"PUT",admin_token,{"gameId":reference},port=admin_port)=={"gameId":reference}
            assert achievement(1).get("belowMao") and achievement(1,peer_port).get("belowMao")
            print("PASS: parallel instances share one reference and switching backfills missed awards",flush=True)

            event = request("/events","POST",tokens[0],{
                "title":"跨玩法并发验收","capacity":8,"templateId":1,"instructions":"本地回归",
                "signupClosesAt":(datetime.now(timezone.utc)+timedelta(minutes=5)).isoformat()},201)["event"]["id"]
            event_path = "/events/"+event
            for token in tokens:
                request(event_path+"/registration","POST",token)
            def open_desk():
                desks = request(event_path+"/scores",token=tokens[0])["desks"]
                return next((desk for desk in desks if desk["open"]),None)
            desk = eventually(open_desk)
            game = event_path+"/scores/desks/"+desk["id"]+"/games/1"
            for seat in desk["seats"]:
                rank = players.index(seat["playerId"])+1
                request(game+"/seats/"+seat["id"],"PUT",tokens[0],{"rank":rank,"version":0},204)

            car_path, round_path = car()
            barrier = Barrier(4)
            def confirm(path, accepted, port):
                barrier.wait(timeout=5)
                return request(path+"/confirm","POST",tokens[0],expected=accepted,port=port)
            with ThreadPoolExecutor(4) as executor:
                futures = [executor.submit(confirm,round_path,(200,409),port) for port in (player_port, peer_port)]
                futures += [executor.submit(confirm,game,(204,409),port) for port in (player_port, peer_port)]
                responses = [future.result() for future in futures]
            assert responses[:2]==[200,200] and sorted(responses[2:])==[204,409],responses
            assert streak(0,"wins")==5 and streak(7,"eighths")==5
            request(round_path+"/disband","POST",tokens[0],expected=204)
            print("PASS: concurrent car/event settlements, duplicate confirmations count each game once",flush=True)

            car_path, round_path = car()
            car_id, round_id = int(car_path.rsplit("/",1)[1]), int(round_path.rsplit("/",1)[1])
            holder = subprocess.Popen(mysql+["--unbuffered"],stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True)
            try:
                holder.stdin.write(f"START TRANSACTION; SELECT id FROM car_sessions WHERE id={car_id} FOR UPDATE;\n")
                holder.stdin.flush()
                assert holder.stdout.readline().strip()==str(car_id)
                # Age the scorecard in another transaction so the scheduled scan sees it
                # while both the scanner and the manual request wait on the car lock.
                sql(f"UPDATE car_round_players SET reported_at=UTC_TIMESTAMP(6)-INTERVAL 16 MINUTE WHERE round_id={round_id}")
                with ThreadPoolExecutor(1) as executor:
                    manual = executor.submit(request,round_path+"/confirm","POST",tokens[0],None,(200,409))
                    try:
                        eventually(lambda: int(sql("SELECT COUNT(DISTINCT w.REQUESTING_ENGINE_TRANSACTION_ID) "
                            "FROM performance_schema.data_lock_waits w JOIN performance_schema.data_locks l "
                            "ON l.ENGINE_LOCK_ID=w.REQUESTING_ENGINE_LOCK_ID "
                            f"WHERE l.OBJECT_SCHEMA='{schema}' AND l.OBJECT_NAME='car_sessions'"))>=2,5)
                    finally:
                        holder.stdin.write("COMMIT;\n")
                        holder.stdin.flush()
                    outcome = manual.result()
                assert outcome in (200,409)
            finally:
                holder.stdin.close()
                holder.wait(timeout=6)
            eventually(lambda: streak(0,"wins")==6 and streak(7,"eighths")==6)
            view=request(car_path,token=tokens[0])
            assert view["currentRound"]["status"]=="confirmed"
            if view["car"]["status"]!="disbanded":
                request(round_path+"/disband","POST",tokens[0],expected=204)
            assert streak(0,"wins")==6 and streak(7,"eighths")==6
            print("PASS: manual and real scheduled confirmation contend; each player is counted once",flush=True)

            # An older event writer also bypasses the achievement service.
            next_game = event_path+"/scores/desks/"+desk["id"]+"/games/2"
            for seat in desk["seats"]:
                rank = players.index(seat["playerId"])+1
                request(next_game+"/seats/"+seat["id"],"PUT",tokens[0],{"rank":rank,"version":0},204)
            game_id = int(sql(f"SELECT id FROM event_games WHERE table_id={int(desk['id'])} AND game_no=2"))
            sql(f"START TRANSACTION; UPDATE event_game_results SET state='confirmed' WHERE game_id={game_id}; "
                f"UPDATE event_games SET status='confirmed',confirmed_at=UTC_TIMESTAMP(6),"
                f"confirmed_by={int(players[0])} WHERE id={game_id}; COMMIT;")
            eventually(lambda: streak(0,"wins")==7 and streak(7,"eighths")==7)
            print("PASS: legacy event confirmation is also reconciled",flush=True)
            # The peer is configured for reference, but must award against other_reference after an update.
            request(settings,"PUT",admin_token,{"gameId":other_reference},port=admin_port)
            assert not achievement(0).get("belowMao")
            _, round_path = car((2,1,3,4,5,6,7,8))
            request(round_path+"/confirm","POST",tokens[0],expected=200,port=peer_port)
            assert achievement(0).get("belowMao") and achievement(0,peer_port).get("belowMao")
            assert sql(f"SELECT COUNT(*) FROM player_achievement_reconciliation WHERE user_id={int(players[0])}")=="0"
            assert sql(f"SELECT COUNT(*) FROM player_achievement_reference_awards WHERE user_id={int(players[0])}")=="1"
            start(new,reference)
            assert achievement(0).get("belowMao") and streak(7,"eighths")==8
            print("PASS: peer settlement uses the database reference before clearing its queue entry",flush=True)
        except BaseException:
            log.flush()
            print(log_path.read_text()[-7000:])
            raise
        finally:
            stop()
            for server in (peer, admin):
                if server and server.poll() is None:
                    server.terminate()
                    server.wait(timeout=15)
