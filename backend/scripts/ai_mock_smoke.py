"""Exercise the cloud adapter without external services or real credentials.

From backend run python3 -Bu scripts/ai_mock_smoke.py. In addition to ai_smoke's
variables, supply JIUGUAN_AI_TEST_JAR and JIUGUAN_DB_URL for an empty local
test schema. Leave the API ports free. This script starts a fresh pair of Java
processes for each of compatible, Kimi Flash and Kimi Pro, reusing one seed.
"""
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager, ExitStack
from decimal import Decimal
from functools import partial
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import re
import socket
import subprocess
import tempfile
from threading import Event, Thread
import time
from urllib.error import URLError
from urllib.parse import urlsplit
import uuid

import ai_smoke as api


MODEL = "mock-loopback"
KEY = "disposable-" + uuid.uuid4().hex
PATH = "/v1/chat/completions"
TEXT = "赛果已出，请核对本轮积分和后续安排。"
UNSAFE = "已晋级 999 人#禁止展示"
REASONING = "private-reasoning-" + uuid.uuid4().hex
UNIT_COST = Decimal("0.00424")  # (120 * 2 + 20 * 200) / 1,000,000


class Provider(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        state = self.server
        body = self.rfile.read(int(self.headers["Content-Length"]))
        request = json.loads(body)
        state.requests.append(request)
        if self.path != PATH or self.headers["Authorization"] != "Bearer " + KEY:
            self.send_error(403)
            return
        if state.behavior == "pause":
            state.arrived.set()
            if not state.release.wait(10):
                self.send_error(504)
                return
        status = 200
        message = UNSAFE if state.behavior == "unsafe" else getattr(state, "answer", TEXT)
        payload = dict(choices=[dict(finish_reason="stop", message=dict(content=message))])
        if state.behavior == "reject":
            status, payload = 429, dict(error="do-not-forward-" + KEY)
        elif state.behavior == "invalid":
            payload["usage"] = dict(prompt_tokens=120.5, completion_tokens=20)
        elif state.behavior == "large":
            payload["padding"] = "x"*140000
        elif state.behavior == "kimi":
            payload["choices"][0]["message"]["reasoning_content"] = REASONING
            payload["usage"] = dict(prompt_tokens=120, completion_tokens=20,
                                    completion_tokens_details=dict(reasoning_tokens=7), **state.cache_usage)
        elif state.behavior != "unknown":
            payload["usage"] = dict(prompt_tokens=120, completion_tokens=20)
        data = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


@contextmanager
def provider():
    with ThreadingHTTPServer(("127.0.0.1", 0), Provider) as server:
        server.requests = []
        server.behavior = "pause"
        server.arrived, server.release = Event(), Event()
        worker = Thread(target=server.serve_forever, daemon=True)
        worker.start()
        try:
            yield server
        finally:
            server.release.set()
            server.shutdown()
            worker.join()


def local_config():
    # Only forward an explicitly reconstructed loopback URL and a short environment
    # allowlist. Do not inherit Spring overrides, live secrets, JVM flags or proxies.
    port = int(api.sql("SELECT @@port"))
    jdbc = f"jdbc:mysql://127.0.0.1:{port}/{api.database}"
    if (os.environ["JIUGUAN_DB_URL"].split("?")[0] != jdbc or
            os.getenv("JIUGUAN_BIND", "127.0.0.1") != "127.0.0.1" or api.sql("SHOW TABLES")):
        raise RuntimeError("Require a new empty test schema on the socket's own loopback port")
    for url in (api.player_api, api.admin_api):
        if not re.fullmatch(r"http://127\.0\.0\.1:\d+/api/v1", url):
            raise RuntimeError("Both ports must be on IPv4 loopback")
        with socket.socket() as probe:
            probe.bind(("127.0.0.1", urlsplit(url).port))
    return jdbc + "?connectionTimeZone=UTC&forceConnectionTimeZoneToSession=true&allowPublicKeyRetrieval=true&useSSL=false"


@contextmanager
def start_java(surface, jdbc, mock, directory, kimi_model):
    admin = surface == "admin"
    url = api.admin_api if admin else api.player_api
    env = {k: os.environ[k] for k in ("PATH", "JAVA_HOME", "LANG", "TMPDIR") if k in os.environ}
    env.update(
        JIUGUAN_BIND="127.0.0.1", PORT=str(urlsplit(url).port), JIUGUAN_SURFACE=surface,
        JIUGUAN_DB_URL=jdbc, JIUGUAN_DB_USER="root", JIUGUAN_DB_PASSWORD="",
        JIUGUAN_AUTH_RATE_LIMIT_PER_MINUTE="10000", JIUGUAN_DRAW_INTERVAL_MS="300",
        JIUGUAN_AI_API_KEY=KEY, JIUGUAN_AI_ENDPOINT=f"http://127.0.0.1:{mock.server_port}{PATH}",
    )
    if kimi_model is None:
        env.update(JIUGUAN_AI_PROVIDER="compatible", JIUGUAN_AI_MODEL=MODEL,
                   JIUGUAN_AI_INPUT_YUAN_PER_MILLION="2", JIUGUAN_AI_OUTPUT_YUAN_PER_MILLION="200")
    else:
        env.update(JIUGUAN_AI_PROVIDER="kimi", JIUGUAN_AI_MODEL=kimi_model)
    jar = Path(os.environ["JIUGUAN_AI_TEST_JAR"]).resolve(strict=True)
    java = str(Path(env["JAVA_HOME"]) / "bin/java") if env.get("JAVA_HOME") else "java"
    log = Path(directory) / (surface + ".log")
    with log.open("wb") as output:
        process = subprocess.Popen([java, "-Djava.net.useSystemProxies=false",
                                    "-Djiuguan.ai.daily-cron=*/1 * * * * *", "-jar", str(jar)],
                                   env=env, cwd=directory, stdout=output, stderr=subprocess.STDOUT)
        try:
            for _ in range(240):
                if process.poll() is not None:
                    break
                try:
                    api.call("/admin/ai/status" if admin else "/ai/status", expected=401, admin=admin)
                    break
                except URLError:
                    time.sleep(0.25)
            else:
                raise TimeoutError(surface + " did not start")
            if process.poll() is not None:
                raise RuntimeError(log.read_text(errors="replace")[-2000:].replace(KEY, "[redacted]"))
            yield
        finally:
            process.terminate()
            try:
                process.wait(timeout=10)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()


@contextmanager
def services(jdbc, mock, kimi_model=None):
    mock.requests.clear()
    with tempfile.TemporaryDirectory() as directory:
        with ExitStack() as stack:
            for surface in ("player", "admin"):
                stack.enter_context(start_java(surface, jdbc, mock, directory, kimi_model))
            yield
        for log in Path(directory).glob("*.log"):
            assert REASONING not in log.read_text(errors="replace")


def exercise(mock):
    db = api.seed(mode="cloud")
    assert db.initial["provider"] == "compatible" and db.initial["model"] == MODEL and db.initial["keyConfigured"]
    generate = partial(api.generate, mode="cloud")
    remaining = partial(api.remaining, mode="cloud")

    def logs():
        return api.call("/admin/ai/logs?limit=30", db.admin, admin=True)

    # Prices make a single reservation > 0.10 and < 0.20. While the first
    # request waits, another instance must see the hold and refuse a second one.
    db.save(db.initial, monthlyBudget=0.20)
    with ThreadPoolExecutor(1) as pool:
        task = pool.submit(generate, db.host, db.report)
        try:
            assert mock.arrived.wait(7), "Local mock did not receive the request"
            pending = db.settings()
            assert pending["spent"] == 0 and 0.10 < pending["reserved"] < 0.20
            assert logs()[0]["status"] == "pending" and remaining(db.host) == 2
            generate(db.admin, db.report, 409, admin=True)
            generate(db.admin, db.daily, 429, admin=True)
            assert remaining(db.admin, admin=True) == 3 and len(mock.requests) == 1
        finally:
            mock.release.set()
        draft = task.result()
    assert not draft["cached"] and TEXT in draft["text"] and draft["model"] == MODEL
    assert db.settings()["reserved"] == 0 and Decimal(str(db.settings()["spent"])) == UNIT_COST
    cached = generate(db.admin, db.report, admin=True)
    assert cached["cached"] and cached["text"] == draft["text"] and cached["remaining"] == 3
    assert len(mock.requests) == 1
    print("PASS: loopback model, cross-instance reservation, deduplication and usage-based settlement")

    mock.behavior = "reject"
    generate(db.player, db.analysis, 502)
    denied = logs()[0]
    assert denied["status"] == "failed" and denied["cost"] == 0 and remaining(db.player) == 3
    mock.behavior = "unsafe"
    generate(db.player, db.analysis, 502)
    invalid = logs()[0]
    assert invalid["status"] == "failed" and Decimal(str(invalid["cost"])) == UNIT_COST
    assert remaining(db.player) == 2
    assert (invalid["inputTokens"], invalid["outputTokens"]) == (120, 20)
    mock.behavior = "ok"
    recovered = generate(db.player, db.analysis)
    assert not recovered["cached"] and TEXT in recovered["text"]
    assert UNSAFE not in recovered["text"] and len(mock.requests) == 4
    assert Decimal(str(db.settings()["spent"])) == UNIT_COST * 3
    print("PASS: upstream rejection, charged invalid content, no cache poisoning and successful retry")

    mock.behavior = "unknown"
    generate(db.admin, db.daily, 502, admin=True)
    uncertain = logs()[0]
    assert uncertain["status"] == "uncertain" and uncertain["cost"] > 0.10
    current = db.settings()
    assert current["reserved"] == 0 and remaining(db.admin, admin=True) == 2
    assert Decimal(str(current["spent"])) == UNIT_COST * 3 + Decimal(str(uncertain["cost"]))
    generate(db.host, db.progress, 429)
    assert generate(db.host, db.report)["cached"] and remaining(db.host) == 2
    assert len(mock.requests) == 5 and api.sql("SELECT COUNT(*) FROM ai_outputs") == "2"
    print("PASS: unknown usage conservatively charged once, budget denies new work but permits cache reads")

    mock.behavior = "ok"
    assert not current["autoDaily"]
    db.save(current, monthlyBudget=50, autoDaily=True)
    for _ in range(60):
        if api.sql("SELECT COUNT(*) FROM ai_calls WHERE actor_id IS NULL AND status='success'") == "1":
            break
        time.sleep(0.2)
    else:
        raise AssertionError("Scheduled report never finished")
    time.sleep(1.2)
    assert len(mock.requests) == 6 and api.sql("SELECT COUNT(*) FROM ai_calls WHERE actor_id IS NULL") == "1"
    news = generate(db.admin, dict(db.daily, cacheOnly=True), admin=True)
    assert news["cached"] and TEXT in news["text"] and remaining(db.admin, admin=True) == 2
    assert len(mock.requests) == 6
    db.save(db.settings(), autoDaily=False)
    print("PASS: one scheduled draft, repeated ticks and admin reads do not trigger another call")

    for malformed in ("invalid", "large"):
        mock.behavior = malformed
        generate(db.host, db.progress, 502)
        assert logs()[0]["status"] == "uncertain" and logs()[0]["cost"] > 0.10
    assert remaining(db.host) == 0
    generate(db.host, db.progress, 429)
    assert len(mock.requests) == 8 and db.settings()["reserved"] == 0
    print("PASS: malformed usage and oversized responses cannot release the reserved budget or bypass quota")

    for body in mock.requests:
        assert body["model"] == MODEL and not body["stream"]
        assert [entry["role"] for entry in body["messages"]] == ["system", "user"]
        assert set(body) == {"model", "messages", "max_tokens", "temperature", "stream"}
    sent = json.dumps(mock.requests, ensure_ascii=False)
    assert api.prefix in draft["text"]
    assert api.prefix not in api.sql("SELECT content FROM ai_outputs")
    visible = json.dumps([{k:v for k,v in draft.items() if k != "text"}, current, logs()], ensure_ascii=False)
    for secret in (api.prefix, "#2026", "请勿回显", api.password, KEY, db.host, db.admin, db.player):
        assert secret not in sent and secret not in visible
    assert UNSAFE not in visible and TEXT not in json.dumps(logs(), ensure_ascii=False)
    print("PASS: model payload and operator logs do not expose identities, credentials or unvalidated content")
    return db


def exercise_kimi(mock, db, model, cost):
    settings = db.settings()
    assert settings["provider"] == "kimi" and settings["model"] == model and settings["keyConfigured"]
    spent = Decimal(str(settings["spent"]))
    generate = partial(api.generate, mode="cloud")
    remaining = partial(api.remaining, mode="cloud")

    def logs():
        return api.call("/admin/ai/logs?limit=30", db.admin, admin=True)

    def check_charge():
        entry = logs()[0]
        assert entry["status"] == "success" and entry["model"] == model
        assert (entry["inputTokens"], entry["outputTokens"]) == (120, 20)
        assert Decimal(str(entry["cost"])) == cost

    mock.behavior = "kimi"
    mock.cache_usage = dict(prompt_tokens_details=dict(cached_tokens=41, cache_write_tokens=30))
    host_left, admin_left = remaining(db.host), remaining(db.admin, admin=True)
    draft = generate(db.host, db.report)
    assert not draft["cached"] and draft["model"] == model and TEXT in draft["text"]
    check_charge()
    cached = generate(db.admin, db.report, admin=True)
    assert cached["cached"] and cached["text"] == draft["text"] and cached["remaining"] == admin_left
    assert len(mock.requests) == 1 and remaining(db.host) == host_left - 1
    spent += cost
    assert Decimal(str(db.settings()["spent"])) == spent

    malformed = (
        dict(prompt_tokens_details=dict(cached_tokens=121)),
        dict(prompt_tokens_details=dict(cached_tokens=41, cache_write_tokens=80)),
        dict(prompt_tokens_details=dict(cache_write_tokens=-1)),
        dict(prompt_tokens_details=dict(cached_tokens=41), cached_tokens=42),
        dict(cached_tokens=1.5),
    )
    for usage in malformed:
        mock.cache_usage = usage
        generate(db.host, db.progress, 502)
        entry = logs()[0]
        assert entry["status"] == "uncertain" and entry["cost"] > 0
        hold = Decimal(api.sql("SELECT reserved FROM ai_calls ORDER BY id DESC LIMIT 1"))
        assert Decimal(str(entry["cost"])) == hold
        spent += hold

    mock.cache_usage = dict(cached_tokens=41)
    recovered = generate(db.host, db.progress)
    assert not recovered["cached"] and TEXT in recovered["text"]
    check_charge()
    current = db.settings()
    assert current["reserved"] == 0 and Decimal(str(current["spent"])) == spent + cost
    assert len(mock.requests) == len(malformed) + 2 and remaining(db.host) == host_left - len(mock.requests)
    for body in mock.requests:
        assert set(body) == {"model", "messages", "stream", "max_completion_tokens", "reasoning_effort"}
        assert body["model"] == model and body["stream"] is False
        assert body["max_completion_tokens"] == 1024 and body["reasoning_effort"] == "low"
        assert [entry["role"] for entry in body["messages"]] == ["system", "user"]
    assert api.prefix not in api.sql("SELECT content FROM ai_outputs")
    assert all(api.prefix not in json.dumps(v["facts"]) and "#2026" not in v["text"] and
               REASONING not in v["text"] and KEY not in v["text"] for v in (draft, cached, recovered))
    visible = json.dumps([recovered, current, logs(), mock.requests], ensure_ascii=False)
    for secret in (REASONING, KEY, api.prefix, "#2026", "请勿回显", api.password, db.host, db.admin, db.player):
        assert secret not in visible
    mock.answer = "前四率为99%，已晋级。"
    generate(db.host, db.analysis, 502)
    assert logs()[0]["status"] == "failed"
    mock.answer = "可以回看近期前四率的变化。\n注意样本数量。"
    review = generate(db.host, db.analysis)
    assert "回看近期前四率" in review["text"] and "99%" not in review["text"]
    brief = mock.requests[-1]["messages"][1]["content"]
    assert "样本较少" in brief and "仅赛事" in brief and not re.search(r"[0-9%]", brief)
    assert "3 局" in review["text"]  # the authoritative facts stay on the server
    del mock.answer
    print(f"PASS: {model} request, cache pricing, malformed usage, retry, shared draft and private reasoning")


if __name__ == "__main__":
    jdbc = local_config()
    with provider() as mock:
        with services(jdbc, mock):
            db = exercise(mock)
            db.save(db.settings(), dailyLimit=25)
        # 79 regular inputs (including 30 five-minute writes), 41 hits and 20 outputs
        # (including 7 reasoning tokens). No price overrides for either Kimi model.
        with services(jdbc, mock, kimi_model=""):
            exercise_kimi(mock, db, "kimi-k3.2-flash", Decimal("0.00031964"))
        with services(jdbc, mock, kimi_model="kimi-k3.1-pro"):
            exercise_kimi(mock, db, "kimi-k3.1-pro", Decimal("0.00244030"))
