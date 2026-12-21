import { test } from "node:test";
import assert from "node:assert/strict";
import { buildTree, parsePs, waitingOf, waitTip, waitsInSeat, gentleSessions, gentleItems } from "../worktrees/mods/agents-tree/model.js";

const R = "/Users/me/mac-workspace";
const ag = (address, cwd, more = {}) => ({ address, name: null, cwd, rank: 1, since: 0, seq: 0, pinned: false, space: `s-${address}`, status: "idle", ...more });
const ask = (terminal, ts, more = {}) => ({ id: `personal:${ts}`, type: "needs-ok", terminal, ts, text: `Question from ${terminal}\nRecommend: a`, card: { question: `Question from ${terminal}` }, ...more });

test("an agent waits on you while its newest open ask (needs-ok or blocked) is on its live terminal and it is not working", () => {
  const agents = [ag("t1", R, { status: "done" }), ag("t2", R, { status: "working" }), ag("t3", R, { status: "idle" }), ag("t4", R, { status: "blocked" })];
  const items = [ask("t1", 100), ask("t1", 300, { card: { question: "Merge it?" } }), ask("t2", 200), ask("t3", 150, { type: "stalled" }), ask("t4", 50, { type: "blocked" }), ask("t9", 400)];
  const w = waitingOf(items, agents);
  assert.deepEqual([...w.keys()].sort(), ["t1", "t4"]);
  assert.deepEqual(w.get("t1"), { ts: 300, question: "Merge it?" });
  assert.equal(w.get("t4").question, "Question from t4");
});

test("an ask without a card question reads the first line of its text", () => {
  const w = waitingOf([{ type: "needs-ok", terminal: "t1", ts: 5, text: "Pick a frame?\nRecommend: 40k" }], [ag("t1", R)]);
  assert.equal(w.get("t1").question, "Pick a frame?");
});

test("no asks, a broken list or no agents: nobody waits", () => {
  assert.equal(waitingOf(null, [ag("t1", R)]).size, 0);
  assert.equal(waitingOf([ask("t1", 1)], null).size, 0);
  assert.equal(waitingOf([{ terminal: "t1" }], [ag("t1", R)]).size, 0);
});

test("the waiting row's hover names who asks, how long ago, the question, and what a click does", () => {
  assert.equal(waitTip("collie-accounts-ultra", "Merge it into main now?", "3m"),
    "collie-accounts-ultra asks · 3m ago\nMerge it into main now?\nClick to answer in its chat");
});

test("a seat counts the agents waiting anywhere in it: its lead, helpers, projects, worktrees and loose agents", () => {
  const list = [
    ag("t1", `${R}/personal`, { name: "orch-personal" }),
    ag("t2", `${R}/personal`),
    ag("t3", `${R}/personal/app/main`),
    ag("t4", `${R}/personal/app/worktrees/fix`),
    ag("t5", `${R}/personal/app/worktrees/fix`),
    ag("t6", `${R}/personal/notes`),
    ag("t7", `${R}/ag/shop/main`),
  ];
  const tree = buildTree(list);
  const seat = (o) => tree.seats.find((s) => s.org === o);
  const waiting = new Map(["t1", "t2", "t3", "t5", "t6", "t7"].map((k) => [k, { ts: 1, question: "q" }]));
  assert.equal(waitsInSeat(seat("personal"), waiting), 5);
  assert.equal(waitsInSeat(seat("ag"), waiting), 1);
  assert.equal(waitsInSeat(seat("cs"), waiting), 0);
});

const PS = [
  "  PID  PPID  %CPU    RSS COMMAND",
  " 8159     1   0.0  1000 /Applications/Gentle Shell.app/Contents/MacOS/gentle-shell-server run",
  "76019  8159   0.1  2000 node /Users/me/.nvm/versions/node/v26/bin/gentle-shell --mode rpc --append-system-prompt /x/agent-instructions.md --extension /x/gentle-ui.ts",
  "96759  8159   0.2  2000 node /Users/me/.nvm/versions/node/v26/bin/gentle-shell --mode rpc --extension /x/gentle-ui.ts",
  "97506 96759  30.0  9000 /Users/me/.gentle-shell/agent/npm/node_modules/claude --output-format stream-json",
  "55000     1   0.0   100 /bin/zsh -c grep gentle-shell --mode rpc",
].join("\n");

test("Gentle Shell sessions are its gentle-shell --mode rpc processes, with the CPU of everything under each", () => {
  const s = gentleSessions(parsePs(PS));
  assert.deepEqual(s.map((x) => x.pid), [76019, 96759]);
  assert.equal(s.find((x) => x.pid === 96759).cpu, 30.2);
});

test("a session becomes a helper item placed by its folder: working while it uses CPU, else idle; one with no folder is left out", () => {
  const items = gentleItems([{ pid: 76019, cpu: 0.1 }, { pid: 96759, cpu: 30.2 }, { pid: 1, cpu: 0 }], new Map([[76019, `${R}/personal`], [96759, R]]));
  assert.deepEqual(items, [
    { address: "gentle:76019", pid: 76019, name: null, title: "Gentle Shell", cwd: `${R}/personal`, gentle: true, status: "idle" },
    { address: "gentle:96759", pid: 96759, name: null, title: "Gentle Shell", cwd: R, gentle: true, status: "working" },
  ]);
});

const gs = (pid, cwd, status = "idle") => ({ address: `gentle:${pid}`, pid, name: null, title: "Gentle Shell", cwd, gentle: true, status });

test("a Gentle Shell session is a helper of the row that owns its folder: the Boss, an org lead, a project's lead on main, a worktree's agent", () => {
  const list = [
    ag("t1", R, { name: "orch-workspace" }),
    ag("t2", `${R}/personal`, { name: "orch-personal" }),
    ag("t3", `${R}/personal/app/main`),
    ag("t4", `${R}/personal/app/worktrees/fix`),
  ];
  const extras = [gs(1, R), gs(2, `${R}/personal`), gs(3, `${R}/personal/app/main`), gs(4, `${R}/personal/app/worktrees/fix`)];
  const tree = buildTree(list, { extras });
  const personal = tree.seats.find((s) => s.org === "personal");
  const app = personal.projects[0];
  assert.deepEqual(tree.helpers.map((h) => h.address), ["gentle:1"]);
  assert.deepEqual(personal.helpers.map((h) => h.address), ["gentle:2"]);
  assert.equal(app.lead.address, "t3");
  assert.deepEqual(app.helpers.map((h) => h.address), ["gentle:3"]);
  assert.deepEqual(app.main.background, []);
  assert.equal(app.checkouts[0].lead.address, "t4");
  assert.deepEqual(app.checkouts[0].helpers.map((h) => h.address), ["gentle:4"]);
  assert.deepEqual(app.checkouts[0].background, []);
});

test("with no row owning its folder a Gentle Shell session keeps a row of its own there, never becoming a lead", () => {
  const extras = [gs(2, `${R}/personal`), gs(3, `${R}/personal/app/main`), gs(4, `${R}/personal/app/worktrees/gui`)];
  const tree = buildTree([ag("t1", R, { name: "orch-workspace" })], { extras });
  const personal = tree.seats.find((s) => s.org === "personal");
  const app = personal.projects[0];
  assert.deepEqual(personal.loose.map((h) => h.address), ["gentle:2"]);
  assert.equal(app.lead, null);
  assert.deepEqual(app.main.background.map((h) => h.address), ["gentle:3"]);
  assert.equal(app.checkouts[0].lead, null);
  assert.deepEqual(app.checkouts[0].background.map((h) => h.address), ["gentle:4"]);
});

test("a sleeper still leads its checkout when no live agent runs there, with a Gentle Shell session as its helper", () => {
  const sleeper = { address: "sleep:fix", name: "fix", title: "fix", cwd: `${R}/personal/app/worktrees/fix`, sleeping: true, since: 5 };
  const tree = buildTree([], { extras: [sleeper, gs(4, `${R}/personal/app/worktrees/fix`)] });
  const c = tree.seats.find((s) => s.org === "personal").projects[0].checkouts[0];
  assert.equal(c.lead.address, "sleep:fix");
  assert.deepEqual(c.helpers.map((h) => h.address), ["gentle:4"]);
});
