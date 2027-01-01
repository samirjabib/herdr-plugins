import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SCRIPT = new URL("../worktrees/mods/agents-map/helpers.py", import.meta.url).pathname;

test("lists the running helpers of the sessions under the asked terminals only", () => {
  const home = mkdtempSync(join(tmpdir(), "agents-map-"));
  const kids = [0, 1].map(() => spawn("/bin/sleep", ["30"]));
  try {
    kids.forEach((kid, i) => {
      const profile = join(home, ".claude-profiles", `p${i}`);
      const dir = join(profile, "projects", "x", `s${i}`, "subagents");
      mkdirSync(join(profile, "sessions"), { recursive: true });
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(profile, "sessions", `${kid.pid}.json`), JSON.stringify({ pid: kid.pid, sessionId: `s${i}` }));
      const helper = (id, meta) => {
        writeFileSync(join(dir, `agent-${id}.meta.json`), JSON.stringify(meta));
        writeFileSync(join(dir, `agent-${id}.jsonl`), "not json, never read\n");
      };
      helper("1", { description: `Find drafts ${i}` });
      helper("2", { description: "Over", finished: true });
      helper("3", { description: "Left behind" });
      utimesSync(join(dir, "agent-3.jsonl"), 1, 1);
      helper("4", {});
    });
    const run = (...pids) => JSON.parse(execFileSync("/usr/bin/python3", [SCRIPT, ...pids.map(String)], { env: { ...process.env, HOME: home }, encoding: "utf8" }));
    const found = run(kids[0].pid);
    assert.deepEqual(Object.keys(found), [String(kids[0].pid)]);
    assert.deepEqual(found[kids[0].pid].map((h) => h.title), ["Find drafts 0", "Helper"]);
    assert.ok(found[kids[0].pid].every((h) => Math.abs(Date.now() - h.since) < 60000));
    assert.deepEqual(run(process.pid)[process.pid].map((h) => h.title).sort(), ["Find drafts 0", "Find drafts 1", "Helper", "Helper"]);
    assert.deepEqual(run(), {});
  } finally {
    kids.forEach((k) => k.kill());
    rmSync(home, { recursive: true });
  }
});
