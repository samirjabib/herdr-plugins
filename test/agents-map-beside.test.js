import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SCRIPT = new URL("../worktrees/mods/agents-map/beside.py", import.meta.url).pathname;

function beside(body) {
  const home = mkdtempSync(join(tmpdir(), "agents-map-beside-"));
  try {
    mkdirSync(join(home, ".local/bin"), { recursive: true });
    writeFileSync(join(home, ".local/bin/hc"), `#!/bin/sh\n${body}\n`);
    chmodSync(join(home, ".local/bin/hc"), 0o755);
    return spawnSync("/usr/bin/python3", [SCRIPT, "t7"], { env: { ...process.env, HOME: home }, input: "", encoding: "utf8", timeout: 10000 });
  } finally { rmSync(home, { recursive: true, force: true }); }
}

test("it attaches to the agent and shows what it prints", () => {
  const r = beside('printf "%s " "$@"; printf "\\033[31mred\\033[0m"');
  assert.equal(r.status, 0);
  assert.match(r.stdout, /^attach --history \d+ t7 \x1b\[31mred\x1b\[0m$/);
});

test("the agent's status and notifications stay with its own terminal, also when they come in pieces", () => {
  const r = beside("printf 'a\\033]7501;state=id'; sleep 0.2; printf 'le\\033\\\\b\\033]9;ping\\007c\\033]2;title\\007d\\033'; sleep 0.2; printf '[1me'");
  assert.equal(r.stdout, "abc\x1b]2;title\x07d\x1b[1me");
});

test("an agent that is gone ends the pane cleanly", () => {
  assert.equal(beside("exit 3").status, 0);
});
