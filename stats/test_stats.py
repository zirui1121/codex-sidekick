"""Run with python -m unittest -v from this directory. No Codex data required."""
from datetime import date, datetime, timedelta
import json
from pathlib import Path
import sqlite3
import tempfile
import threading
import time
import unittest
from unittest.mock import patch

import stats


MAIN = "12345678-1234-4321-aaaa-123456789012"
SUB = "87654321-1234-4321-aaaa-123456789012"
REVIEW = "99999999-1234-4321-aaaa-123456789012"
TIME = datetime.now().astimezone().replace(hour=12, minute=0, second=0, microsecond=0)


def line(kind, data, seconds=0, ordinal=0):
    return (json.dumps({"timestamp": (TIME + timedelta(seconds=seconds)).isoformat(),
                        "ordinal": ordinal, "type": kind, "payload": data}) + "\n").encode()


def meta(uid=MAIN, role="user", **fields):
    return line("session_meta", dict(id=uid, thread_source=role,
                                     base_instructions="secret_instructions", **fields))


def event(what, seconds=0, **fields):
    return line("event_msg", dict(type=what, **fields), seconds)


def raw(a=100, b=50, c=20):
    return dict(input_tokens=a, cached_input_tokens=b, output_tokens=c,
                reasoning_output_tokens=5, total_tokens=a + c)


def response(key="response_key", uid=MAIN, seconds=2, ordinal=4, **fields):
    return line("token_usage_record", dict(thread_id=uid, turn_id="turn", response_id=key,
               model="model-A", usage=raw(), thread_token_usage=raw(99999), **fields),
               seconds, ordinal)


def context(total=100):
    return event("token_count", 3, info=dict(model_context_window=128000,
                 last_token_usage=raw(), total_token_usage=raw(total)))


class Stats(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(dir=Path(__file__).parent)
        self.base = Path(self.tmp.name)
        self.home = self.base / "home"
        self.cache = self.base / "cache"
        self.sessions = self.home / "sessions" / "2026"
        self.sessions.mkdir(parents=True)
        self.main = self.sessions / ("rollout-" + MAIN + ".jsonl")
        self.args = ["--cache", str(self.cache), "--home", str(self.home)]

    def tearDown(self):
        self.tmp.cleanup()

    def result(self):
        stats.main(self.args)
        r = json.loads((self.cache / "usage.json").read_bytes())
        self.assertTrue(r["complete"])
        self.assertEqual(r["issues"], 0)
        return r

    def test_only_matching_terminal_events_are_done(self):
        start = meta() + event("task_started", turn_id="turn") + response()
        self.main.write_bytes(start + event("task_complete", 8, turn_id="other"))
        self.assertEqual(self.result()["threads"][0]["completedAt"], 0)
        with self.main.open("ab") as f:
            f.write(event("task_complete", 9, turn_id="turn"))
        data = self.result()["threads"][0]
        self.assertEqual(data["completedAt"], int(TIME.timestamp()) + 9)
        with self.main.open("ab") as f:
            f.write(event("task_started", 10, turn_id="next"))
        self.assertEqual(self.result()["threads"][0]["completedAt"], 0)
        with self.main.open("ab") as f:
            f.write(event("turn_aborted", 12, turn_id="next"))
        self.assertEqual(self.result()["threads"][0]["completedAt"], 0)

    def test_upgrade_terminal_cache_without_recounting(self):
        raw = meta() + line("response_item", {"type": "message", "content": "X" * 60000})
        self.main.write_bytes(raw + event("task_complete", 11, turn_id="turn"))
        size = self.main.stat().st_size
        s = dict(role="main", turn="turn", pos=size, size=size, start=0)
        self.assertEqual(stats.terminal(MAIN, s, self.main), int(TIME.timestamp()) + 11)
        for patch_data in (dict(role="sub"), dict(role="review"), dict(start=3),
                           dict(pos=size-1), dict(turn="mismatch")):
            self.assertEqual(stats.terminal(MAIN, dict(s, **patch_data), self.main), 0)
        with self.main.open("ab") as f:
            f.write(event("turn_aborted", 12, turn_id="turn"))
        s.update(size=self.main.stat().st_size, pos=self.main.stat().st_size)
        self.assertEqual(stats.terminal(MAIN, s, self.main), 0)

    def test_realistic_counter_speed_and_privacy(self):
        db = sqlite3.connect(self.home / "state_5.sqlite")
        db.execute("CREATE TABLE threads (id text, name text, title text)")
        db.execute("INSERT INTO threads VALUES(?,?,?)", (MAIN, "explicit name", "secret_title"))
        db.commit()
        db.close()
        self.main.write_bytes(meta() + event("task_started", turn_id="turn")
             + event("item_completed", item={"type":"UserMessage", "content":"secret_prompt" * 70000})
             + event("item_completed", item={"type":"AgentMessage", "content":"secret_message"})
             + line("response_item", {"type":"message","content":"secret_output"})
             + response() + context() + context() + response() + response("second", seconds=5)
             + event("task_complete", 6, turn_id="turn", duration_ms=8000))
        r = self.result()
        t = r["threads"][0]
        self.assertEqual((t["input"], t["cached"], t["output"], t["total"], t["requests"]), (200,100,40,240,2))
        self.assertEqual((t["context"], t["window"], t["tps"]), (120,128000,5))
        self.assertEqual(r["periods"]["all"]["messages"], 2)
        self.assertNotIn("name", t)
        self.assertNotIn("explicit name", json.dumps(r))
        for file in self.cache.iterdir():
            self.assertNotIn("secret_", file.read_text("utf-8"))
            self.assertNotIn("response_key", file.read_text("utf-8"))

    def test_fork_and_review(self):
        self.main.write_bytes(meta() + response())
        (self.sessions / (SUB + ".jsonl")).write_bytes(
            meta(SUB, "subagent", subagent_history_start_ordinal=3)
            + meta() + response("copied", MAIN, ordinal=1) + response("copied", MAIN, ordinal=3)
            + response("own", SUB, ordinal=4))
        (self.sessions / (REVIEW + ".jsonl")).write_bytes(meta(REVIEW, "guardian_review") + response("r", REVIEW))
        p = self.result()["periods"]["all"]
        self.assertEqual((p["sessions"], p["subTokens"], p["reviewTokens"], p["total"]), (1,120,120,360))
        self.assertEqual(p["models"][0]["requests"], 3)

    def test_append_half_line_restart_truncate_replace_retire(self):
        self.main.write_bytes(meta() + response() + response("next")[:110])
        self.assertEqual(self.result()["threads"][0]["total"], 120)
        with patch.object(stats, "scan", side_effect=AssertionError("rescanned unchanged file")):
            self.assertEqual(self.result()["threads"][0]["total"], 120)
        with self.main.open("ab") as f:
            f.write(response("next")[110:])
        self.assertEqual(self.result()["threads"][0]["total"], 240)
        self.main.write_bytes(meta() + response("new"))
        self.assertEqual(self.result()["threads"][0]["total"], 120)
        self.main.write_bytes(meta() + response("replacement") + context())
        self.assertEqual(self.result()["threads"][0]["requests"], 1)
        self.main.unlink()
        self.assertEqual(self.result()["threads"], [])

    def test_legacy_snapshot(self):
        (self.home / "session_index.jsonl").write_text(json.dumps(dict(id=MAIN,thread_name="fallback")), encoding="utf-8")
        self.main.write_bytes(meta() + line("turn_context", {"model": "old"})
                              + context() + context() + context(220))
        t = self.result()["threads"][0]
        self.assertNotIn("name", t)
        self.assertEqual((t["model"],t["total"],t["tps"]), ("old",240,None))

    def test_windows_and_unique_sessions(self):
        self.main.write_bytes(meta() + b"".join(response(str(d), seconds=-86400*d) for d in [0,6,7,29,30]))
        p = self.result()["periods"]
        self.assertEqual([(p[k]["activeDays"], p[k]["sessions"], p[k]["total"]) for k in ["7","30","all"]],
                         [(2,1,240),(4,1,480),(5,1,600)])

    def test_pause_and_stop(self):
        self.main.write_bytes(meta() + response())
        self.cache.mkdir()
        pause = self.cache / "pause"
        pause.touch()
        stop = threading.Event()
        thread = threading.Thread(target=stats.main, args=(self.args + ["--watch"], stop), daemon=True)
        thread.start()
        try:
            time.sleep(.1)
            self.assertFalse((self.cache / "usage.json").exists())
            pause.unlink()
            for i in range(30):
                if (self.cache / "usage.json").exists():
                    break
                time.sleep(.05)
            self.assertTrue((self.cache / "usage.json").exists())
        finally:
            stop.set()
            thread.join(1)
        self.assertFalse(thread.is_alive())


if __name__ == "__main__":
    unittest.main()
