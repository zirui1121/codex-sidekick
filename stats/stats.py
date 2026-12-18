"""Offline Codex usage indexer. The source logs and the Codex DB are read-only.

Public snapshot: usage.json. Private incremental index: usage-index.json.
Neither contains message bodies, prompts, account IDs or tool arguments.
Only the explicit short session name is exported for window matching.
"""

import argparse
from contextlib import closing
from datetime import date, datetime, timedelta, timezone
import hashlib
import json
import os
from pathlib import Path
import re
import sqlite3
import threading
import time


VERSION = 3
UUID = re.compile(r"([a-fA-F0-9]{8}-(?:[a-fA-F0-9]{4}-){3}[a-fA-F0-9]{12})\.jsonl$")
ROW_KIND = re.compile(rb'"type"\s*:\s*"([A-Za-z_]+)"')
ITEM_KIND = re.compile(rb'"item"\s*:\s*\{\s*"type"\s*:\s*"(UserMessage|AgentMessage)"')
THREAD_ID = re.compile(rb'"thread_id"\s*:\s*"([^"]{1,64})"')
TIME = re.compile(rb'"timestamp"\s*:\s*"([^"]{1,40})"')
MAX_RECORD = 512 * 1024
BLOCK = 8 * 1024 * 1024
NUMBERS = ("input", "cached", "output", "total", "requests")


def number(value):
    return max(0, int(value)) if isinstance(value, (int, float)) else 0


def clean(value, limit=100):
    return " ".join(value.split())[:limit] if isinstance(value, str) else ""


def stamp(value):
    dt = datetime.fromisoformat(value)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.timestamp()


def usage(raw):
    a = number(raw.get("input_tokens"))
    b = min(a, number(raw.get("cached_input_tokens")))
    c = number(raw.get("output_tokens"))
    return [a, b, c, number(raw.get("total_tokens")) or a + c, 1]


def empty():
    return dict.fromkeys(NUMBERS, 0)


def add(target, values):
    for key, n in zip(NUMBERS, values):
        target[key] += n


def names(home):
    """Avoid threads.title, preview and first_user_message, which may be prompts."""
    result = {}
    try:
        with (home / "session_index.jsonl").open("rb") as f:
            for line in f:
                try:
                    x = json.loads(line)
                    result[x["id"]] = clean(x["thread_name"], 96)
                except (ValueError, KeyError, TypeError):
                    continue
    except OSError:
        pass
    try:
        db = max((q for q in home.glob("state_*.sqlite") if q.stem[6:].isdigit()),
                 key=lambda q: int(q.stem[6:]))
        # Avoid creating a new -shm sidecar when Codex is closed.
        mode = "?mode=ro" if Path(str(db) + "-shm").exists() else "?mode=ro&immutable=1"
        with closing(sqlite3.connect(db.as_uri() + mode, uri=True, timeout=.08)) as conn:
            for uid, name in conn.execute("SELECT id,name FROM threads WHERE name IS NOT NULL"):
                if name:
                    result[uid] = clean(name, 96)
    except (sqlite3.Error, ValueError, OSError):
        pass
    return result


def inventory(home):
    """Walk session folders only. On Windows scandir supplies size and mtime."""
    files = {}
    issues = 0
    folders = [home / key for key in ("archived_sessions", "sessions")]
    while folders:
        folder = folders.pop()
        try:
            with os.scandir(folder) as stream:
                for entry in stream:
                    if entry.is_symlink():
                        continue
                    if entry.is_dir(follow_symlinks=False):
                        if os.name == "nt" and os.path.isjunction(entry.path):
                            continue
                        folders.append(entry.path)
                        continue
                    match = UUID.search(entry.name)
                    if match and entry.is_file(follow_symlinks=False):
                        st = entry.stat(follow_symlinks=False)
                        key = match[1].lower()
                        data = (st.st_mtime_ns, st.st_size, entry.path)
                        if key not in files or data > files[key]:
                            files[key] = data
        except FileNotFoundError:
            continue
        except OSError:
            issues += 1
    return files, issues


def fresh(uid):
    return dict(id=uid, role="main", model="", days={}, context=None, window=None,
                updated=0, tps=None, pos=0, size=0, mtime=0, start=0, turn="",
                out=0, modern=False, skip=0, responseHashes=[], errors=0)


def dayrow(s, ts):
    day = date.fromtimestamp(ts).isoformat()
    s["updated"] = max(s["updated"], int(ts))
    return s["days"].setdefault(day, {"models": {}, "messages": 0})


def speed(s, milliseconds):
    if milliseconds > 0 and s["out"]:
        s["tps"] = round(s["out"] * 1000 / milliseconds, 2)


def record(s, ts, model, values):
    if values[3] <= 0:
        return
    model = clean(model) or s["model"] or "unknown"
    s["model"] = model
    data = dayrow(s, ts)["models"].setdefault(model, [0] * len(NUMBERS))
    for i, n in enumerate(values):
        data[i] += n
    s["context"] = values[3]
    s["out"] += values[2]
    if s["start"]:
        speed(s, (ts - s["start"]) * 1000)


def consume(s, row, initial):
    """Parse just the small telemetry rows. Large messages use header fields only."""
    head = row[:1024]
    first = ROW_KIND.search(head, 0, 210)
    if not first:
        return
    kind = first[1]
    if kind == b"session_meta" and not initial:
        return
    if s["skip"]:
        ordinal = re.search(rb'"ordinal"\s*:\s*(\d+)', head[:120])
        if ordinal and int(ordinal[1]) < s["skip"]:
            return
        s["skip"] = 0
    if kind not in (b"event_msg", b"token_usage_record", b"turn_context", b"session_meta"):
        return
    if kind == b"event_msg":
        second = ROW_KIND.search(head, first.end(), 360)
        if not second:
            return
        event = second[1]
        if event in (b"item_completed", b"user_message", b"agent_message"):
            if s["role"] != "main" or (event == b"item_completed" and not ITEM_KIND.search(head[:512])):
                return
            uid = THREAD_ID.search(head[:280])
            if uid and uid[1].decode() != s["id"]:
                return
            when = TIME.search(head[:180])
            if when:
                dayrow(s, stamp(when[1].decode()))["messages"] += 1
            return
        if event not in (b"task_started", b"task_complete", b"turn_aborted", b"token_count"):
            return
    if len(row) == MAX_RECORD and not row.endswith(b"\n"):
        return
    x = json.loads(row)
    p = x["payload"]
    if p.get("thread_id") and p["thread_id"] != s["id"]:
        return
    ts = stamp(x["timestamp"])
    if kind == b"session_meta":
        source = p.get("source")
        source_type = p.get("thread_source")
        if source_type == "guardian_review":
            s["role"] = "review"
        elif source_type == "subagent" or p.get("agent_path") or (
                isinstance(source, dict) and "subagent" in source):
            s["role"] = "sub"
        s["skip"] = number(p.get("subagent_history_start_ordinal"))
        s["updated"] = int(ts)
    elif kind == b"turn_context":
        s["model"] = clean(p.get("model")) or s["model"]
    elif kind == b"token_usage_record":
        values = usage(p.get("usage") or {})
        if not values[3]:
            return
        s["modern"] = True
        response = p.get("response_id")
        if response:
            # Bound duplicate detection. Do not retain the original response IDs.
            digest = hashlib.blake2s(response.encode(), digest_size=10).hexdigest()
            if digest in s["responseHashes"]:
                return
            s["responseHashes"] = (s["responseHashes"] + [digest])[-24:]
        if p.get("turn_id") and s["turn"] != p["turn_id"]:
            s.update(turn=p["turn_id"], start=0, out=0)
        # Never sum thread_token_usage. Forks can inherit their parent's totals.
        record(s, ts, p.get("model"), values)
    elif event == b"task_started":
        s.update(turn=p.get("turn_id"), start=ts, out=0)
        s["window"] = number(p.get("model_context_window")) or s["window"]
    elif event in (b"turn_aborted", b"task_complete"):
        if p.get("turn_id") and s["turn"] != p["turn_id"]:
            return
        if s["start"] and event == b"task_complete":
            speed(s, number(p.get("duration_ms")) or (ts - s["start"]) * 1000)
        s.update(start=0, out=0)
    elif event == b"token_count":
        info = p.get("info") or {}
        s["window"] = number(info.get("model_context_window")) or s["window"]
        last = usage(info.get("last_token_usage") or {})
        if last[3]:
            s["context"] = last[3]
        # Older builds have no per-response records. A rate-limit refresh can
        # repeat the same cumulative total; increment only when this changes.
        if s["modern"]:
            return
        whole = usage(info.get("total_token_usage") or {})
        prev = s.get("whole")
        if whole[3]:
            if whole == prev:
                return
            s["whole"] = whole
        if last[3]:
            record(s, ts, None, last)
        elif whole[3] and (not prev or whole[3] > prev[3]):
            diff = [max(0, a - b) for a, b in zip(whole[:4], (prev or [0] * 4))]
            record(s, ts, None, diff + [1])
            s["context"] = None


def anchor(stream, pos):
    """Detect replaced or truncated-and-regrown logs before trusting offsets."""
    start = max(0, pos - 512)
    stream.seek(start)
    return hashlib.blake2s(stream.read(pos - start), digest_size=16).hexdigest()


def scan(uid, source, previous, throttle):
    mtime, size, path = source
    with open(path, "rb", buffering=256 * 1024) as stream:
        if previous and size > previous["size"] and anchor(stream, previous["pos"]) == previous.get("anchor"):
            s = previous
        else:
            s = fresh(uid)
        stream.seek(s["pos"])
        pos = checked = s["pos"]
        while pos < size:
            row = stream.readline(min(MAX_RECORD, size - pos))
            if not row:
                break
            tail = row
            while True:
                pos += len(tail)
                if pos - checked >= BLOCK:
                    checked = pos
                    throttle()
                if tail.endswith(b"\n") or pos >= size:
                    break
                tail = stream.readline(min(MAX_RECORD, size - pos))
                if not tail:
                    break
            if not tail.endswith(b"\n"):
                break  # Writer has not finished this record. Retry at next append.
            try:
                consume(s, row, s["pos"] == 0)
            except (ValueError, TypeError, AttributeError, KeyError, OverflowError, RecursionError):
                s["errors"] += 1
            s["pos"] = pos
        s.update(mtime=mtime, size=size, anchor=anchor(stream, s["pos"]))
        return s


def bucket():
    return dict(empty(), subTokens=0, reviewTokens=0, sessions=set(), messages=0,
                dates=set(), models={})


def finalize(b):
    b["activeDays"] = len(b.pop("dates"))
    b["sessions"] = len(b["sessions"])
    b["models"] = sorted(b["models"].values(), key=lambda v: -v["total"])
    return b


def summarize(index, titles, complete=True, issues=0, today=None):
    today = today or date.today()
    periods = {k: bucket() for k in ("7", "30", "all")}
    since = {k: (today - timedelta(days=int(k) - 1)).isoformat() for k in ("7", "30")}
    until = today.isoformat()
    daily, threads = {}, []
    errors = 0
    for uid, s in index.items():
        role = s["role"]
        errors += s["errors"]
        t = dict(empty(), id=uid, name=titles.get(uid, ""), sub=role != "main", role=role,
                 **{key: s[key] for key in ("model", "updated", "context", "window", "tps")})
        for day, row in s["days"].items():
            if day not in daily:
                daily[day] = dict(bucket(), date=day)
            bins = [daily[day], periods["all"]]
            bins.extend(periods[k] for k, start in since.items() if start <= day <= until)
            for b in bins:
                b["dates"].add(day)
                if role == "main":
                    b["sessions"].add(uid)
                    b["messages"] += row["messages"]
            for model, data in row["models"].items():
                add(t, data)
                for b in bins:
                    add(b, data)
                    if role == "sub":
                        b["subTokens"] += data[3]
                    elif role == "review":
                        b["reviewTokens"] += data[3]
                    if model not in b["models"]:
                        b["models"][model] = dict(empty(), model=model)
                    add(b["models"][model], data)
        threads.append(t)
    for b in daily.values():
        finalize(b)
        del b["models"]
    return dict(updated=int(time.time()), complete=complete, issues=issues, recordErrors=errors,
                threads=sorted(threads, key=lambda t: -t["updated"]),
                daily=[daily[k] for k in sorted(daily)],
                periods={k: finalize(v) for k, v in periods.items()})


def write(path, data):
    temp = path.with_name(path.name + "." + str(os.getpid()) + ".tmp")
    temp.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    try:
        for attempt in range(6):
            try:
                os.replace(temp, path)
                return
            except PermissionError:
                if attempt == 5:
                    raise
                time.sleep(.03)
    finally:
        temp.unlink(missing_ok=True)


def load(path, home):
    try:
        cache = json.loads(path.read_bytes())
        if cache["version"] == VERSION and cache["home"] == str(home):
            return cache["files"]
    except (OSError, ValueError, KeyError, TypeError):
        pass
    return {}


def run(home, folder, watch, stop):
    folder.mkdir(parents=True, exist_ok=True)
    cache = folder / "usage-index.json"
    output = folder / "usage.json"
    pause = folder / "pause"
    index = load(cache, home)
    old_titles, old_date, old_errors = {}, None, None

    def publish(complete):
        write(output, summarize(index, titles, complete, errors))
        write(cache, dict(version=VERSION, home=str(home), files=index))

    def throttle():
        if stop.wait(.025):
            raise InterruptedError()
        while watch and pause.exists():
            if stop.wait(.6):
                raise InterruptedError()

    while not stop.is_set():
        if watch and pause.exists():
            stop.wait(.6)
            continue
        try:
            files, errors = inventory(home)
            titles = names(home)
            titles = {k: titles.get(k) or old_titles.get(k, "") for k in files}
            retired = set(index) - set(files)
            for key in retired:
                del index[key]
            changed = [(key, data) for key, data in files.items()
                       if key not in index or (index[key]["mtime"], index[key]["size"]) != data[:2]]
            last_save = time.monotonic()
            ordered = sorted(changed, key=lambda item: -item[1][0])
            for number_done, (uid, source) in enumerate(ordered, 1):
                if stop.is_set():
                    return
                if watch and pause.exists():
                    throttle()
                try:
                    index[uid] = scan(uid, source, index.get(uid), throttle)
                except InterruptedError:
                    return
                except OSError:
                    index.pop(uid, None)
                    errors += 1
                if watch and number_done < len(ordered) and time.monotonic() - last_save > 1.3:
                    publish(False)
                    last_save = time.monotonic()
            if changed or retired or titles != old_titles or old_date != date.today() or errors != old_errors or not output.exists():
                publish(True)
            old_titles, old_date, old_errors = titles, date.today(), errors
        except OSError:
            if not watch:
                raise
            old_date = None
        if not watch:
            return
        stop.wait(4.0)


def main(argv=None, stop=None):
    parser = argparse.ArgumentParser(description="Local Codex usage indexer")
    parser.add_argument("--cache", type=Path, required=True)
    parser.add_argument("--home", type=Path, default=Path(os.getenv("CODEX_HOME") or Path.home() / ".codex"))
    parser.add_argument("--watch", action="store_true")
    args = parser.parse_args(argv)
    run(args.home.resolve(), args.cache.resolve(), args.watch, stop or threading.Event())


if __name__ == "__main__":
    main()
