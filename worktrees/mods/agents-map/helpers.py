import glob
import json
import os
import subprocess
import sys
import time

STALE = 30 * 60


def read(path):
    try:
        with open(path, encoding="utf-8") as fh:
            got = json.load(fh)
        return got if isinstance(got, dict) else {}
    except (OSError, ValueError):
        return {}


def parents():
    out = subprocess.run(["/bin/ps", "-axo", "pid=,ppid="], capture_output=True, text=True).stdout
    return {int(a): int(b) for a, b in (line.split() for line in out.splitlines())}


def owner(pid, up, asked):
    seen = set()
    while pid and pid not in seen:
        if pid in asked:
            return pid
        seen.add(pid)
        pid = up.get(pid)
    return None


def running(profile, session):
    out = []
    folder = os.path.join(glob.escape(profile), "projects", "*", glob.escape(session), "subagents")
    for meta in sorted(glob.glob(os.path.join(folder, "agent-*.meta.json"))):
        about = read(meta)
        try:
            fresh = time.time() - os.path.getmtime(meta[: -len(".meta.json")] + ".jsonl") < STALE
            since = int(getattr(os.stat(meta), "st_birthtime", os.path.getmtime(meta)) * 1000)
        except OSError:
            fresh = False
        if fresh and not about.get("finished"):
            out.append({"title": str(about.get("description") or "Helper"), "since": since})
    return out


def main(asked):
    if not asked:
        return {}
    up, out = parents(), {}
    home = os.path.expanduser("~")
    for file in sorted(glob.glob(home + "/.claude-profiles/*/sessions/*.json") + glob.glob(home + "/.claude/sessions/*.json")):
        name = os.path.basename(file)[: -len(".json")]
        pid = int(name) if name.isdigit() else None
        top = owner(pid, up, asked) if pid in up else None
        session = str(read(file).get("sessionId") or "") if top else ""
        if session:
            out.setdefault(top, []).extend(running(os.path.dirname(os.path.dirname(file)), session))
    return {k: v for k, v in out.items() if v}


print(json.dumps(main({int(x) for x in sys.argv[1:] if x.isdigit()})))
