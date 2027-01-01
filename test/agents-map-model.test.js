import test from "node:test";
import assert from "node:assert/strict";
import * as map from "../worktrees/mods/agents-map/model.js";
import * as tree from "../worktrees/mods/agents-tree/model.js";

const WS = "/Users/x/mac-workspace";
const term = (address, over = {}) => ({ address, name: address, cwd: `${WS}/personal/tidy/worktrees/${address}`, parent: null, requester: null, status: "working", title: address, ...over });
const lead = term("lead", { name: "orch-personal", cwd: `${WS}/personal` });

test("path rules agree with agents-tree's", () => {
  for (const dir of [`${WS}/personal/tidy/main`, `${WS}/ag/shop/worktrees/a/src`, `${WS}/cs`, WS, "/tmp", null]) {
    assert.equal(map.orgOfDir(dir), tree.orgOfDir(dir));
    assert.deepEqual(map.projectOf(dir), tree.projectOf(dir));
    assert.equal(map.worktreeOf(dir), tree.worktreeOf(dir));
    assert.equal(map.orgRootOf(dir), tree.orgRootOf(dir));
  }
  for (const n of ["orch-workspace", "orch-ag", "orch-ag-shop", null]) assert.equal(map.orchOf(n), tree.orchOf(n));
  const asks = [{ type: "needs-ok", terminal: "a", ts: 1, card: { question: "A4 or Letter?" } }, { type: "blocked", terminal: "b", ts: 2, text: "Key?" }];
  const live = [{ address: "a", status: "idle" }, { address: "b", status: "working" }];
  assert.deepEqual(map.waitingOf(asks, live), tree.waitingOf(asks, live));
});

test("each agent hangs from whoever started it, over a terminal that is no agent too", () => {
  const list = [lead, term("a", { parent: "lead" }), term("b", { parent: "sh" })];
  const parents = map.parentsOf(list, [...list, { address: "sh", parent: "a" }]);
  assert.deepEqual([...parents], [["lead", null], ["a", "lead"], ["b", "a"]]);
});

test("with its parent gone, an agent hangs from its requester, then from its org's lead", () => {
  const list = [lead, term("a", { requester: "b" }), term("b", { parent: "gone" })];
  assert.deepEqual([...map.parentsOf(list, list)], [["lead", null], ["a", "b"], ["b", "lead"]]);
});

test("a parent loop ends at the lead", () => {
  const list = [lead, term("a", { parent: "b" }), term("b", { parent: "a" })];
  const p = map.parentsOf(list, list);
  for (const a of ["a", "b"]) {
    let x = a, n = 0;
    while (p.get(x) && n < 5) { x = p.get(x); n += 1; }
    assert.equal(x, "lead");
  }
});

const work = [
  { id: "local-1", state: "done", project: "tidy", prs: [], worktrees: [{ project: "tidy", worktree: "a", last_at: 9 }] },
  { id: "local-2", state: "doing", project: "tidy", prs: ["https://github.com/x/tidy/pull/30", "https://github.com/x/tidy/pull/31"], worktrees: [{ project: "tidy", worktree: "a", last_at: 5 }] },
];

test("a card says its project, its open ticket and its last PR", () => {
  assert.deepEqual(map.workOf(term("a").cwd, { personal: work }), { org: "personal", project: "tidy", ticket: "local-2", pr: { number: 31, url: "https://github.com/x/tidy/pull/31" } });
});

test("no ticket leaves only the project, and outside a project nothing", () => {
  assert.deepEqual(map.workOf(`${WS}/personal/tidy/main`, { personal: work }), { org: "personal", project: "tidy", ticket: null, pr: null });
  assert.deepEqual(map.workOf(WS, { personal: work }), { org: "other", project: null, ticket: null, pr: null });
});

test("an org's agent never takes another org's ticket", () => {
  assert.equal(map.workOf(`${WS}/cs/tidy/worktrees/a`, { personal: work }).ticket, null);
});

test("the step comes from the feature doc's tasks", () => {
  const doc = "## Tasks\n- [x] T1 Read it · S1 · done\n- [ ] T2 Later · S2\n- [ ] T3 Build the mod, `check` · S1 · inline · running\n\n## Log\n- [ ] T9 no";
  assert.deepEqual(map.stepOf(doc), { name: "Build the mod, check", at: 3, of: 3 });
  assert.deepEqual(map.stepOf("## Tasks\n- [x] T1 A\n- [ ] T2 B"), { name: "B", at: 2, of: 2 });
  assert.equal(map.stepOf("## Tasks\n- [x] T1 A"), null);
  assert.equal(map.stepOf(null), null);
});


test("a thread draws itself piece by piece, each one starting when the last ends", () => {
  const s = map.strokes([[100, 0], [100, 30], [20, 30], [20, 60]]);
  assert.deepEqual(s.bars.map((b) => b.grow), ["down", "left", "down"]);
  assert.equal(s.corners.length, 2);
  for (let i = 1; i < s.bars.length; i += 1) assert.ok(s.bars[i].delay >= s.bars[i - 1].delay + s.bars[i - 1].ms);
  assert.ok(s.end >= s.bars.at(-1).delay + s.bars.at(-1).ms);
  assert.deepEqual(map.strokes([[5, 0], [5, 9], [5, 20]]).corners, []);
});

test("Fit shrinks to the pane but keeps the text readable", () => {
  assert.equal(map.fit({ w: 500, h: 300 }, { width: 1000, height: 800 }), 1);
  assert.equal(map.fit({ w: 1250, h: 300 }, { width: 1000, height: 800 }), 0.8);
  assert.equal(map.fit({ w: 9000, h: 300 }, { width: 1000, height: 800 }), 0.6);
});

test("a see-through line color becomes the solid color it looks like, so crossing threads don't darken", () => {
  assert.equal(map.solid("#ffffff80", "#000000"), "#808080");
  assert.equal(map.solid("#ffffff", "#000000"), "#ffffff");
  assert.equal(map.solid("#fff", "#000000"), "#fff");
});

test("an agent stopped on a prompt waits on you like one with an open question", () => {
  const list = [term("a", { status: "blocked" }), term("b"), term("c", { status: "blocked" })];
  const needs = map.needsOf(new Map([["c", { question: "A4 or Letter?" }]]), list);
  assert.deepEqual([...needs].map(([k, v]) => [k, v.question]), [["c", "A4 or Letter?"], ["a", "Answer it in its terminal"]]);
});

test("stepping through agents wraps both ways and starts at the ends", () => {
  const ids = ["a", "b", "c"];
  assert.equal(map.stepTo(ids, null, 1), "a");
  assert.equal(map.stepTo(ids, null, -1), "c");
  assert.equal(map.stepTo(ids, "a", 1), "b");
  assert.equal(map.stepTo(ids, "c", 1), "a");
  assert.equal(map.stepTo(ids, "a", -1), "c");
  assert.equal(map.stepTo(ids, "gone", 1), "a");
  assert.equal(map.stepTo([], "a", 1), null);
});

test("the ODD view reads the goal, the specs and each task with its state", () => {
  const doc = ["# Signup form asks for less", "", "Objective: short form", "", "## Specs", "- S1 **Fewer fields**: \"only email\"", "- S2 Draft kept", "", "## Tasks",
    "- [x] T1 Pick the fields · S1 · inline · done (abc123)", "- [ ] T2 Save the draft · S2 · inline · running", "- [ ] T3 Ship it · S1,S2 · inline", "", "## Log", "- [ ] T9 not a task"].join("\n");
  assert.deepEqual(map.oddOf(doc), {
    title: "Signup form asks for less",
    specs: [{ id: "S1", text: "Fewer fields: \"only email\"" }, { id: "S2", text: "Draft kept" }],
    tasks: [{ id: "T1", text: "Pick the fields", state: "done" }, { id: "T2", text: "Save the draft", state: "running" }, { id: "T3", text: "Ship it", state: "open" }],
    done: 1,
  });
  assert.equal(map.oddOf(null), null);
  assert.equal(map.oddOf("# Only a title"), null);
});

test("uncommitted work reads as files and lines, clean as clean", () => {
  assert.equal(map.changesOf(" M a.js\n?? b.js\n", " 1 file changed, 12 insertions(+), 3 deletions(-)\n"), "2 files, +12 −3");
  assert.equal(map.changesOf("?? b.js\n", ""), "1 file");
  assert.equal(map.changesOf("", ""), "Nothing uncommitted");
});

test("a step that starts with a note keeps its name", () => {
  const name = (line) => map.stepOf(`## Tasks\n- [ ] ${line}`)?.name;
  assert.equal(name("T5 (promised to the client, not started) Price table · S1"), "Price table");
  assert.equal(name("T5 (promised · not started): **Price table** · S1"), "Price table");
  assert.equal(name("T5 · (promised) · Price table · S1"), "Price table");
  assert.equal(name("T5 Price table (promised) · S1"), "Price table (promised)");
  assert.equal(name("T5 (promised to the client) · S1"), "promised to the client");
});

test("an ask whose text says nothing points to its terminal", () => {
  const list = [{ address: "a", status: "idle" }];
  const said = (ask) => map.waitingOf([{ type: "needs-ok", terminal: "a", ts: 1, ...ask }], list).get("a").question;
  assert.equal(said({ card: { question: "list" } }), "Answer it in its terminal");
  assert.equal(said({ text: "" }), "Answer it in its terminal");
  assert.equal(said({ card: { question: "Push?" } }), "Push?");
  assert.equal(said({ card: { question: "A4 or Letter" } }), "A4 or Letter");
});

const at = (address, place, over = {}) => term(address, { cwd: `${WS}/personal/${place}`, parent: "lead", ...over });
const draw = (list, over = {}) => map.board(list, over.terminals ?? list, over);

test("each project is a box with its worktrees' agents, under the org's lead", () => {
  const b = draw([term("boss", { name: "orch-workspace", cwd: WS }), lead, at("a", "tidy/worktrees/a"), at("b", "notes/worktrees/b"), at("c", "tidy/main")]);
  assert.equal(b.boss.address, "boss");
  assert.deepEqual(b.orgs.map((o) => [o.org, o.lead.address, o.groups.map((g) => g.name)]), [["personal", "lead", ["tidy", "notes"]]]);
  const [tidy] = b.orgs[0].groups;
  assert.deepEqual(tidy.items.map((i) => [i.agent.address, i.place, i.worktree]), [["a", "a", true], ["c", "main", false]]);
  assert.equal(tidy.worktrees, 1);
});

test("an org picked shows only its agents, and an org without a lead says so", () => {
  const list = [term("boss", { name: "orch-workspace", cwd: WS }), term("a"), term("s", { cwd: `${WS}/cs/site/main` })];
  const b = draw(list, { org: "personal" });
  assert.equal(b.boss, null);
  assert.deepEqual(b.orgs.map((o) => [o.org, o.lead]), [["personal", null]]);
  assert.ok(!JSON.stringify(b).includes('"s"'));
});

test("agents outside a project keep a box of their own in their org", () => {
  const b = draw([lead, term("a", { cwd: `${WS}/personal` }), term("x", { cwd: "/tmp" })]);
  assert.deepEqual(b.orgs.map((o) => [o.org, o.groups.map((g) => g.name)]), [["personal", ["No project"]], ["other", ["No project"]]]);
});

test("who waits or works is a card, who does nothing is a line", () => {
  const list = [lead, at("w", "tidy/worktrees/w"), at("i", "tidy/worktrees/i", { status: "idle" }), at("d", "tidy/main", { status: "done" }), at("q", "tidy/worktrees/q", { status: "idle" }), at("h", "tidy/worktrees/h", { status: "idle" })];
  const [g] = draw(list, { waiting: new Map([["q", { question: "A4?" }]]), helpers: new Map([["h", [{ title: "Read" }]]]) }).orgs[0].groups;
  assert.deepEqual(g.items.map((i) => i.agent.address), ["w", "q", "h"]);
  assert.deepEqual(g.idle.map((i) => i.agent.address), ["i", "d"]);
});

const shared = [{ id: "local-9", state: "doing", prs: [], worktrees: ["a", "b", "c"].map((worktree) => ({ project: "tidy", worktree, last_at: 1 })) }, { id: "local-8", state: "doing", prs: [], worktrees: [{ project: "tidy", worktree: "d", last_at: 1 }] }];

test("agents of one ticket go together inside their project, a lone one stays a plain card", () => {
  const list = [lead, at("a", "tidy/worktrees/a"), at("d", "tidy/worktrees/d"), at("b", "tidy/worktrees/b"), at("c", "tidy/worktrees/c", { status: "idle" })];
  const [g] = draw(list, { work: { personal: shared } }).orgs[0].groups;
  assert.deepEqual(g.items.map((i) => i.ticket ?? i.agent.address), ["local-9", "d"]);
  assert.deepEqual(g.items[0].cards.map((c) => c.agent.address), ["a", "b"]);
  assert.deepEqual(g.items[0].idle.map((c) => c.agent.address), ["c"]);
  assert.equal(g.items[1].job.ticket, "local-8");
  assert.deepEqual(g.idle, []);
});

test("a worker's subagents and background terminals are lines inside its card", () => {
  const cwd = `${WS}/personal/tidy/worktrees/a`;
  const list = [lead, at("a", "tidy/worktrees/a"), term("b", { parent: "a", cwd, inPane: false, title: "Side job" })];
  const terminals = [...list.map((x) => ({ ...x, state: "live" })), { address: "t", parent: "a", state: "live", name: "suite", created_ms: 5 }, { address: "z", parent: "a", state: "exited", name: "old" }];
  const [g] = draw(list, { terminals, helpers: new Map([["a", [{ title: "Find drafts", since: 7 }]]]) }).orgs[0].groups;
  assert.equal(g.items.length, 1);
  assert.deepEqual(g.items[0].subs, [{ title: "Side job", address: "b", status: "working", since: null }, { title: "Find drafts", address: "a", status: "working", since: 7 }]);
  assert.deepEqual(g.items[0].jobs, [{ title: "suite", address: "t", since: 5 }]);
  assert.deepEqual(g.items[0].rows.map((r) => [r.kind, r.title]), [["sub", "Side job"], ["sub", "Find drafts"], ["job", "suite"]]);
});

test("a sub-agent that asks, has a pane or has its own subagents keeps its card", () => {
  const cwd = `${WS}/personal/tidy/worktrees/a`;
  const kid = (address, over) => term(address, { parent: "a", cwd, inPane: false, ...over });
  const list = [lead, at("a", "tidy/worktrees/a"), kid("b", { status: "blocked" }), kid("c", { inPane: true }), kid("d"), kid("e")];
  const [g] = draw(list, { helpers: new Map([["d", [{ title: "x" }]]]) }).orgs[0].groups;
  assert.deepEqual(g.items.map((i) => i.agent.address), ["a", "b", "c", "d"]);
  assert.deepEqual(g.items[0].subs.map((s) => s.address), ["e"]);
});

test("many subagents become two and a count, and none is lost", () => {
  const many = Array.from({ length: 6 }, (_, i) => ({ title: `h${i}` }));
  const [g] = draw([lead, at("a", "tidy/worktrees/a")], { helpers: new Map([["a", many]]) }).orgs[0].groups;
  assert.deepEqual(g.items[0].rows.map((r) => r.title), ["h0", "h1", "4 more subagents"]);
  assert.equal(g.items[0].subs.length, 6);
});

const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const crowd = Array.from({ length: 7 }, (_, p) => Array.from({ length: p + 1 }, (_, i) => at(`p${p}n${i}`, `p${p}/worktrees/w${i}`, { status: i % 2 ? "idle" : "working" }))).flat();

test("no box covers another, all start inside the map, and threads touch both ends", () => {
  const b = draw([term("boss", { name: "orch-workspace", cwd: WS }), lead, ...crowd, term("s", { cwd: `${WS}/cs/site/main` })]);
  for (const width of [4000, 1300, 700, 300]) {
    const c = map.layout(b, width);
    for (const x of c.boxes) {
      assert.ok(x.x >= 0 && x.y >= 0 && x.x + x.w <= c.w && x.y + x.h <= c.h, x.id);
      for (const y of c.boxes) if (x !== y) assert.ok(!overlap(x, y), `${x.id} over ${y.id}`);
    }
    const of = new Map(c.boxes.map((x) => [x.id, x]));
    assert.equal(c.threads.length, c.boxes.length - 1);
    for (const t of c.threads) {
      const p = of.get(t.from), k = of.get(t.to), a = t.points[0], z = t.points.at(-1);
      assert.deepEqual(a, [p.x + p.w / 2, p.y + p.h]);
      assert.ok((z[1] === k.y && z[0] === k.x + k.w / 2) || (z[0] === k.x && z[1] > k.y && z[1] < k.y + k.h));
      for (let i = 1; i < t.points.length; i += 1) assert.ok(t.points[i][0] === t.points[i - 1][0] || t.points[i][1] === t.points[i - 1][1]);
    }
  }
});

test("less width stacks the projects instead of shrinking them out of sight", () => {
  const b = draw([lead, ...crowd]);
  const wide = map.layout(b, 4000), tight = map.layout(b, 500);
  assert.ok(tight.w < wide.w && tight.h > wide.h);
});

test("the arrows walk every agent once, in the order the map shows them", () => {
  const list = [term("boss", { name: "orch-workspace", cwd: WS }), at("i", "tidy/main", { status: "idle" }), at("w", "tidy/worktrees/w"), lead, at("n", "notes/main")];
  assert.deepEqual(map.orderOf(draw(list)), ["boss", "lead", "w", "i", "n"]);
});

test("an agent's name says what it is, never a shell", () => {
  const cwd = `${WS}/personal/tidy/worktrees/export-pdf`;
  assert.equal(map.nameOf({ title: "Export to PDF", name: "x", cwd }), "Export to PDF");
  assert.equal(map.nameOf({ title: "zsh", name: null, cwd, program: "zsh" }), "Export pdf");
  assert.equal(map.nameOf({ title: "zsh", name: "side-job", cwd }), "Side job");
  assert.equal(map.nameOf({ title: "~/mac-workspace", name: "-zsh", cwd: `${WS}/personal/tidy/main`, program: "Claude Code" }), "Claude Code");
  assert.equal(map.nameOf({ title: "zsh", name: null, cwd: "/tmp", program: "zsh" }), "Agent");
  assert.equal(map.nameOf({ title: "Anything", name: "orch-workspace", cwd: WS }), "Boss");
  assert.equal(map.nameOf({ title: "Anything", name: "orch-personal", cwd: WS }), "Personal lead");
  assert.equal(map.nameOf({ title: "zsh", name: "orch-personal-tidy", cwd }), "Project lead");
});

test("each role has its icon", () => {
  assert.deepEqual(["orch-workspace", "orch-cs", "orch-ag-shop", "export-pdf", null].map((name) => map.roleOf({ name })), ["boss", "lead", "lead", "agent", "agent"]);
});

const ask = (over = {}) => ({ id: "personal:1", type: "needs-ok", terminal: "a", ts: 1, text: "A4 or Letter?\nRecommend: A4", choices: ["a4", "letter"],
  card: { question: "A4 or Letter?", recommendation: "A4", options: [{ label: "A4", answer: "a4", effect: "Fits Europe" }, { label: "Letter", answer: "letter" }] }, ...over });

test("a question is answered from the card with its options, the recommended one marked", () => {
  assert.deepEqual(map.askOf([ask()], "a"), { id: "personal:1", question: "A4 or Letter?", since: 1, here: true, options: [
    { label: "A4", effect: "Fits Europe", recommended: true }, { label: "Letter", effect: null, recommended: false }] });
  assert.equal(map.askOf([ask()], "b"), null);
  assert.equal(map.askOf([ask({ type: "ready" })], "a"), null);
  assert.deepEqual(map.askOf([ask({ card: null, choices: [] })], "a").options, []);
  assert.equal(map.askOf([ask(), ask({ id: "personal:2", ts: 2 })], "a").id, "personal:2");
});

test("merges, pushes and consents are never answered from the card, nor anything else in that terminal", () => {
  for (const guarded of [{ merge: { repo: "x/y" } }, { handoff: { id: 1 } }, { choices: ["granted", "declined"] }]) {
    assert.equal(map.askOf([ask(guarded)], "a").here, false);
    assert.equal(map.askOf([ask({ id: "personal:0", ts: 0, ...guarded }), ask()], "a").here, false);
    assert.equal(map.askOf([ask({ terminal: "z", ...guarded }), ask()], "a").here, true);
  }
});

test("the answer names its question, on one line", () => {
  assert.equal(map.answerText("Letter", "personal:1"), "Answer to ask personal:1: Letter");
  assert.equal(map.answerText("  /Letter,\nplease ", "personal:1"), "Answer to ask personal:1: /Letter, please");
});

test("the card sits at the right, or below when the map is narrow", () => {
  assert.deepEqual(map.cardPlace({ width: 1000, height: 800 }), { side: "right", size: 330, room: { width: 642, height: 800 } });
  const low = map.cardPlace({ width: 560, height: 800 });
  assert.equal(low.side, "bottom");
  assert.equal(low.room.width, 560);
  assert.ok(low.size >= 300 && low.room.height + low.size < 800);
});

test("the map knows where each agent is, so it can scroll to the picked one", () => {
  const cwd = `${WS}/personal/tidy/worktrees/a`;
  const list = [lead, at("a", "tidy/worktrees/a"), at("d", "tidy/worktrees/d"), at("b", "tidy/worktrees/b"), at("c", "tidy/worktrees/c", { status: "idle" }), at("i", "tidy/main", { status: "idle" }), term("k", { parent: "a", cwd, inPane: false })];
  const drawing = map.layout(draw(list, { work: { personal: shared } }), 2000);
  const box = drawing.boxes.find((x) => x.kind === "group");
  const spots = ["a", "b", "c", "d", "i"].map((id) => map.spotOf(drawing, id));
  for (const [n, spot] of spots.entries()) {
    assert.ok(spot.y > box.y && spot.y + spot.h < box.y + box.h);
    if (n) assert.ok(spot.y >= spots[n - 1].y + spots[n - 1].h);
  }
  assert.deepEqual(map.spotOf(drawing, "k"), spots[0]);
  assert.equal(map.spotOf(drawing, "lead").y, 0);
  assert.equal(map.spotOf(drawing, "gone"), null);
});

test("an idle agent whose subagent still works keeps its card, so the subagent shows", () => {
  const cwd = `${WS}/personal/tidy/worktrees/a`;
  const kid = (status) => draw([lead, at("a", "tidy/worktrees/a", { status: "idle" }), term("b", { parent: "a", cwd, inPane: false, status })]).orgs[0].groups[0];
  assert.deepEqual(kid("working").items.map((i) => [i.agent.address, i.rows.map((r) => r.address)]), [["a", ["b"]]]);
  assert.deepEqual(kid("idle").idle.map((i) => i.agent.address), ["a"]);
});

test("an answer only goes to the question it was given for", () => {
  const open = [ask(), ask({ id: "personal:2", ts: 2 })];
  assert.equal(map.stopOf([ask()], "a", "personal:1", {}), null);
  assert.match(map.stopOf(open, "a", "personal:1", {}), /question changed/);
  assert.match(map.stopOf([], "a", "personal:1", {}), /no longer open/);
  assert.match(map.stopOf([ask()], "a", "personal:1", { "personal:1": "A4" }), /already answered/);
  assert.match(map.stopOf([ask({ merge: { repo: "x/y" } })], "a", "personal:1", {}), /in its terminal/);
});

test("answers sent are remembered, the newest fifty", () => {
  let kept = {};
  for (let i = 0; i < 60; i += 1) kept = map.remember(kept, `personal:${i}`, "A4");
  assert.equal(Object.keys(kept).length, 50);
  assert.equal(kept["personal:59"], "A4");
  assert.equal(kept["personal:0"], undefined);
});

test("a lead shows its own subagents and grows to fit them, pushing its projects down", () => {
  const list = [term("boss", { name: "orch-workspace", cwd: WS }), lead, at("a", "tidy/worktrees/a")];
  const plain = map.layout(draw(list), 2000), busy = map.layout(draw(list, { helpers: new Map([["lead", [{ title: "Read" }]], ["boss", [{ title: "Plan" }]]]) }), 2000);
  const box = (d, id) => d.boxes.find((x) => x.id === id);
  for (const id of ["lead-boss", "lead-personal"]) assert.ok(box(busy, id).h > box(plain, id).h);
  for (const t of busy.threads) assert.deepEqual(t.points[0][1], box(busy, t.from).y + box(busy, t.from).h);
  for (const t of busy.threads) assert.equal(t.points.at(-1)[1], box(busy, t.to).y);
});

test("no agent is lost: not one without a folder, not a second one with a lead's name", () => {
  const b = draw([lead, term("n", { cwd: undefined, inPane: false }), term("m", { cwd: undefined, inPane: false }), term("l2", { name: "orch-personal", cwd: `${WS}/personal` })]);
  assert.deepEqual(map.orderOf(b).sort(), ["l2", "lead", "m", "n"]);
});

test("a skill is not typed in a terminal with an approval open", () => {
  assert.equal(map.skillStop([], "a"), null);
  assert.equal(map.skillStop([ask()], "a"), null);
  assert.match(map.skillStop([ask({ merge: { repo: "x/y" } })], "a"), /in its terminal/);
  assert.match(map.skillStop([ask({ choices: ["granted", "declined"] })], "a"), /in its terminal/);
  assert.equal(map.skillStop([ask({ merge: { repo: "x/y" } })], "b"), null);
});

test("when the open questions cannot be read, nothing is sent and the reason is told", () => {
  for (const items of [undefined, null, {}]) {
    assert.match(map.stopOf(items, "a", "personal:1", {}), /could not be checked/);
    assert.match(map.skillStop(items, "a"), /could not be checked/);
  }
});

test("a lead that waits on you lights the line from the Boss", () => {
  const boss = term("boss", { name: "orch-workspace", cwd: WS });
  const lit = (waiting) => map.layout(draw([boss, lead, at("a", "tidy/worktrees/a")], { waiting: new Map(waiting) }), 2000).threads.filter((x) => x.waits).map((x) => x.to);
  assert.deepEqual(lit([]), []);
  assert.deepEqual(lit([["lead", { question: "Go?" }]]), ["lead-personal"]);
});
