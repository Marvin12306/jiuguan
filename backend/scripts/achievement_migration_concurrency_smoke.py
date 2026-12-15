"""Local MySQL regression for V30 recovery races. Requires JDK jdb and three fresh schemas."""
import os
import select
import subprocess
import tempfile
import time
from contextlib import ExitStack
from pathlib import Path
from urllib.parse import urlsplit, urlunsplit
from urllib.error import HTTPError
from urllib.request import Request, urlopen

source = (Path(__file__).resolve().parents[1]
          / "src/main/java/cn/jiuguan/AchievementMigrationRecovery.java").read_text().splitlines()
jar = os.environ["JIUGUAN_CURRENT_JAR"]
legacy_jar = os.environ["JIUGUAN_ORIGINAL_V30_JAR"]
schemas = [os.environ[f"JIUGUAN_TEST_DB_{scenario}"] for scenario in ("INTERLEAVE", "MISMATCH", "FAILED")]
assert len(set(schemas)) == 3 and all(name.startswith("jg_achievement_") for name in schemas)
mysql = ["mysql", "--no-defaults", "-uroot", "--socket=" + os.environ["JIUGUAN_TEST_SOCKET"], "-N"]


def sql(schema, statement):
    return subprocess.check_output(mysql + [schema, "-e", statement], text=True).strip()


def ready(port, app):
    """服务就绪探测。接口一律要求登录，所以匿名读 /cars 返回 401 也算已经起来。"""
    deadline = time.monotonic() + 20
    while time.monotonic() < deadline:
        assert app.poll() is None, f"server on port {port} exited"
        try:
            with urlopen(f"http://127.0.0.1:{port}/api/v1/cars", timeout=1) as response:
                if response.status in (200, 401):
                    return
        except HTTPError as error:
            if error.code == 401:
                return
            time.sleep(.1)
        except OSError:
            pass
        time.sleep(.1)
    raise AssertionError(f"server on port {port} did not become ready")


def stop(process):
    if process.poll() is None:
        process.kill()
        process.wait(timeout=10)


def debugger_breakpoint(app, marker, stack):
    line, = (number for number, text in enumerate(source, 1) if marker in text)
    debugger = subprocess.Popen(["jdb", "-J-Duser.language=en", "-attach", "127.0.0.1:48341"],
                                stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    stack.callback(stop, debugger)

    def send(command):
        debugger.stdin.write((command + "\n").encode())
        debugger.stdin.flush()

    send("ignore uncaught java.lang.Throwable")
    send(f"stop at cn.jiuguan.AchievementMigrationRecovery:{line}")
    send("cont")
    deadline = time.monotonic() + 20
    trace = b""
    while time.monotonic() < deadline and app.poll() is None:
        if select.select([debugger.stdout], [], [], .2)[0]:
            chunk = os.read(debugger.stdout.fileno(), 4096)
            if not chunk:
                break
            trace += chunk
            if b"Breakpoint hit" in trace:
                return send
    raise AssertionError(trace.decode(errors="replace"))


def wait_for_recovery_lock(schema, process):
    deadline = time.monotonic() + 15
    while time.monotonic() < deadline:
        assert process.poll() is None, "waiting process exited before taking the lock"
        waiting = sql(schema, "SELECT COUNT(*) FROM information_schema.processlist "
                              f"WHERE db='{schema}' AND state='User lock' AND info LIKE 'SELECT GET_LOCK(%'")
        if waiting == "1":
            return
        time.sleep(.1)
    raise AssertionError("peer never waited for the recovery lock")


def run_scenario(schema, scenario):
    _, _, jdbc = os.environ["JIUGUAN_DB_URL"].partition("jdbc:")
    url = urlsplit(jdbc)
    db_url = "jdbc:" + urlunsplit(url._replace(path="/" + schema))
    with tempfile.TemporaryDirectory(prefix="jg-ach-migration-") as output, ExitStack() as stack:
        logs = []

        def launch(artifact, port, *, debug=False, failed_attempt=None):
            log_path = Path(output) / f"backend-{len(logs)}.log"
            logs.append(log_path)
            log = stack.enter_context(log_path.open("w"))
            args = ["java"]
            if debug:
                args += ["-agentlib:jdwp=transport=dt_socket,server=y,suspend=y,address=127.0.0.1:48341"]
            settings = {"JIUGUAN_DB_URL": db_url}
            if failed_attempt:
                # Use the same MySQL session timestamp for both failed attempts.
                settings.update(JIUGUAN_DB_URL=db_url + "&sessionVariables=timestamp=1780000000",
                                SPRING_FLYWAY_INSTALLED_BY=failed_attempt)
            process = subprocess.Popen(args + ["-jar", artifact], stdout=log, stderr=subprocess.STDOUT,
                                       env={**os.environ, **settings,
                                            "JIUGUAN_SURFACE": "player", "PORT": str(port)})
            stack.callback(stop, process)
            return process, log_path

        try:
            legacy, _ = launch(legacy_jar, 48339)
            ready(48339, legacy)
            if scenario == "failed":
                registration = Request("http://127.0.0.1:48339/api/v1/auth/register",
                                       b'{"username":"migration_fixture","password":"LocalTestFixture!","gameId":"Fixture#1234"}',
                                       {"Content-Type": "application/json"}, method="POST")
                with urlopen(registration, timeout=5) as response:
                    assert response.status == 201
            stop(legacy)
            assert sql(schema, "SELECT checksum FROM flyway_schema_history WHERE version='30' AND success") == "789472978"
            if scenario == "failed":
                sql(schema, "DELETE FROM player_achievement_reconciliation; "
                            "ALTER TABLE player_achievement_reconciliation ADD CHECK (pending_count=1); "
                            "DELETE FROM flyway_schema_history WHERE version='30'")
                initial, _ = launch(jar, 48339, failed_attempt="initial")
                assert initial.wait(timeout=20) != 0
                failure_row = ("SELECT installed_rank, UNIX_TIMESTAMP(installed_on), checksum, success, installed_by "
                               "FROM flyway_schema_history WHERE version='30'")
                original = sql(schema, failure_row).split("\t")
                assert original[1:] == ["1780000000", "1006079222", "0", "initial"]
                first, first_log = launch(jar, 48339, debug=True, failed_attempt="retry")
                marker = "writeV30History(connection, table, migration, false);"
            else:
                first, first_log = launch(jar, 48339, debug=True)
                marker = ("writeV30History(connection, table, migration, true);" if scenario == "mismatch"
                          else "Arrays.stream(flyway.info()")
            deadline = time.monotonic() + 10
            while "Listening for transport" not in first_log.read_text():
                assert first.poll() is None and time.monotonic() < deadline
                time.sleep(.1)
            resume = debugger_breakpoint(first, marker, stack)
            if scenario == "failed":
                waiter, waiter_log = launch(jar, 48340, failed_attempt="waiter")
                wait_for_recovery_lock(schema, waiter)
                assert sql(schema, failure_row).split("\t") == original
                resume("cont")
                assert first.wait(timeout=20) != 0 and waiter.wait(timeout=20) != 0
                assert "Detected failed migration to version 30" in waiter_log.read_text()
                assert sql(schema, failure_row).split("\t") == [*original[:4], "retry"]
                assert sql(schema, "SELECT COUNT(*) FROM flyway_schema_history WHERE version='31'") == "0"
                print("PASS: waiting startup leaves the new same-second V30 failure intact", flush=True)
                return
            if scenario == "mismatch":
                # Introduce a second discrepancy after V30 passed the recovery guards.
                sql(schema, "UPDATE flyway_schema_history SET checksum=12345 WHERE version='29'")
                resume("cont")
                assert first.wait(timeout=20) != 0
                assert "checksum mismatch for migration version 29" in first_log.read_text().lower()
                assert sql(schema, "SELECT checksum FROM flyway_schema_history WHERE version='29'") == "12345"
                assert sql(schema, "SELECT COUNT(*) FROM flyway_schema_history WHERE version='31'") == "0"
                print("PASS: V29 mismatch introduced after V30 validation is preserved and startup fails", flush=True)
            else:
                second, _ = launch(jar, 48340)
                wait_for_recovery_lock(schema, second)
                resume("cont")
                ready(48339, first)
                ready(48340, second)
                assert sql(schema, "SELECT COUNT(*) FROM flyway_schema_history WHERE version='31' AND success") == "1"
                assert sql(schema, "SELECT COUNT(*) FROM player_achievement_reference_setting") == "1"
                print("PASS: waiting instance validates after peer repairs V30 and migrates V31", flush=True)
            assert sql(schema, "SELECT checksum FROM flyway_schema_history WHERE version='30' AND success") == "1006079222"
        except BaseException:
            for log in logs:
                print(log.read_text()[-5000:])
            raise


for schema, scenario in zip(schemas, ("interleave", "mismatch", "failed")):
    run_scenario(schema, scenario)
