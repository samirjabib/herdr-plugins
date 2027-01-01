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

test("an org picked shows only its agents, under a seat when it has no lead", () => {
  const list = [term("boss", { name: "orch-workspace", cwd: WS }), term("a"), term("s", { cwd: `${WS}/cs/site/main` })];
  const f = map.forest(list, list, "personal");
  assert.equal(f.length, 1);
  assert.equal(f[0].seat, "personal");
  assert.deepEqual(f[0].kids.map((k) => k.agent.address), ["a"]);
  assert.ok(!JSON.stringify(f).includes('"s"'));
});

test("All hangs every org's lead from the Boss", () => {
  const list = [term("boss", { name: "orch-workspace", cwd: WS }), lead, term("a", { parent: "lead" })];
  const f = map.forest(list, list, "all");
  assert.equal(f.length, 1);
  assert.equal(f[0].agent.address, "boss");
  assert.equal(f[0].kids[0].agent.address, "lead");
  assert.equal(f[0].kids[0].kids[0].agent.address, "a");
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

const node = (id, ...kids) => ({ id, kids });
const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

test("the lead sits centered over its agents and no card covers another", () => {
  const c = map.chart([node("l", node("a", node("a1"), node("a2")), node("b"), node("c"))], { width: 4000 });
  const at = Object.fromEntries(c.cards.map((x) => [x.id, x]));
  assert.ok(at.l.y < at.a.y && at.a.y < at.a1.y);
  assert.equal(at.a.x + at.a.w / 2, (at.a1.x + at.a2.x + at.a2.w) / 2);
  for (const x of c.cards) for (const y of c.cards) if (x !== y) assert.ok(!overlap(x, y), `${x.id} over ${y.id}`);
  assert.equal(c.threads.length, 5);
});

test("too many agents for the width stack in columns", () => {
  const many = [node("l", ...Array.from({ length: 12 }, (_, i) => node(`n${i}`)))];
  const wide = map.chart(many, { width: 9000 }), tight = map.chart(many, { width: 1300 });
  assert.ok(tight.w < wide.w && tight.h > wide.h);
  for (const x of tight.cards) for (const y of tight.cards) if (x !== y) assert.ok(!overlap(x, y), `${x.id} over ${y.id}`);
});

test("every thread runs from its parent's edge to its agent's edge", () => {
  for (const width of [9000, 1300]) {
    const c = map.chart([node("l", ...Array.from({ length: 12 }, (_, i) => node(`n${i}`)))], { width });
    const at = new Map(c.cards.map((x) => [x.id, x]));
    for (const t of c.threads) {
      const p = at.get(t.from), k = at.get(t.to), a = t.points[0], z = t.points.at(-1);
      assert.deepEqual(a, [p.x + p.w / 2, p.y + p.h]);
      assert.ok((z[1] === k.y && z[0] === k.x + k.w / 2) || (z[0] === k.x && z[1] > k.y && z[1] < k.y + k.h));
      for (let i = 1; i < t.points.length; i += 1) assert.ok(t.points[i][0] === t.points[i - 1][0] || t.points[i][1] === t.points[i - 1][1]);
    }
  }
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

test("a lead's card is short and its threads start at its own edge", () => {
  const list = [lead, term("a", { parent: "lead" })];
  const c = map.chart(map.forest(list, list, "personal"), { width: 4000 });
  const [l, a] = ["lead", "a"].map((id) => c.cards.find((x) => x.id === id));
  assert.ok(l.h < a.h);
  assert.equal(c.threads[0].points[0][1], l.y + l.h);
  assert.equal(a.y, l.h + map.CARD.rise);
});

test("five agents stay in one row while the text is still readable", () => {
  const five = [node("l", ...["a", "b", "c", "d", "e"].map((id) => node(id)))];
  assert.equal(new Set(map.chart(five, { width: 1000 }).cards.filter((x) => x.id !== "l").map((x) => x.y)).size, 1);
});

test("running helpers hang small from the agent that launched them, and past four they are a count", () => {
  const list = [lead, term("a", { parent: "lead" }), term("b", { parent: "a", cwd: term("a").cwd, inPane: false })];
  const helpers = new Map([["a", [{ title: "Find drafts" }, { title: "Check links" }]]]);
  const a = map.forest(list, list, "personal", helpers)[0].kids[0];
  assert.deepEqual(a.kids.map((k) => k.helper), [{ title: "b", address: "b", status: "working" }, { title: "Find drafts", address: "a", status: "working" }, { title: "Check links", address: "a", status: "working" }]);
  const many = map.forest(list.slice(0, 2), list, "personal", new Map([["a", Array.from({ length: 7 }, (_, i) => ({ title: `h${i}` }))]]))[0].kids[0];
  assert.deepEqual(many.kids.map((k) => k.helper.title), ["h0", "h1", "h2", "4 more helpers"]);
});

test("a sub-agent that asks something, or has its own pane, keeps a full card", () => {
  const cwd = term("a").cwd;
  const list = [lead, term("a", { parent: "lead" }), term("b", { parent: "a", cwd, inPane: true }), term("c", { parent: "a", cwd, inPane: false, status: "blocked" })];
  assert.ok(map.forest(list, list, "personal", new Map())[0].kids[0].kids.every((k) => k.agent && !k.helper));
});

test("helpers stack in one column of small cards that nothing covers", () => {
  const list = [lead, term("a", { parent: "lead" }), term("b", { parent: "a" }), term("c", { parent: "lead" })];
  const roots = map.forest(list, list, "personal", new Map([["a", [{ title: "x" }, { title: "y" }]]]));
  for (const width of [4000, 700]) {
    const c = map.chart(roots, { width });
    const small = c.cards.filter((x) => x.id.startsWith("help-"));
    assert.equal(small.length, 2);
    assert.ok(small.every((x) => x.h === map.CARD.mini && x.x === small[0].x));
    for (const x of c.cards) for (const y of c.cards) if (x !== y) assert.ok(!overlap(x, y), `${x.id} over ${y.id}`);
    for (const s of small) assert.deepEqual(c.threads.find((t) => t.to === s.id).points.at(-1), [s.x, s.y + s.h / 2]);
  }
});

test("helpers alone don't widen the chart: they tuck under their agent, in a stacked column too", () => {
  const ids = Array.from({ length: 8 }, (_, i) => `n${i}`);
  const list = [lead, ...ids.map((id) => term(id, { parent: "lead" }))];
  const with2 = new Map(ids.map((id) => [id, [{ title: "x" }, { title: "y" }]]));
  for (const width of [4000, 800]) {
    const bare = map.chart(map.forest(list, list, "personal"), { width }), c = map.chart(map.forest(list, list, "personal", with2), { width });
    assert.equal(c.w, bare.w);
    for (const x of c.cards) for (const y of c.cards) if (x !== y) assert.ok(!overlap(x, y), `${x.id} over ${y.id}`);
    assert.equal(c.threads.length, 24);
  }
});

test("a sub-agent that launched helpers of its own keeps a full card, so they stay on the map", () => {
  const list = [lead, term("a", { parent: "lead" }), term("b", { parent: "a", cwd: term("a").cwd, inPane: false })];
  const b = map.forest(list, list, "personal", new Map([["b", [{ title: "Find drafts" }]]]))[0].kids[0].kids[0];
  assert.equal(b.agent.address, "b");
  assert.deepEqual(b.kids.map((k) => k.helper.title), ["Find drafts"]);
});

test("a lead that waits on you gets the full height, so its question fits", () => {
  const list = [lead, term("a", { parent: "lead" })];
  const h = (waiting) => map.chart(map.forest(list, list, "personal", new Map(), waiting), { width: 4000 }).cards.find((c) => c.id === "lead").h;
  assert.equal(h(new Map([["lead", { question: "Ship it?" }]])), map.CARD.h);
  assert.equal(h(new Map()), map.CARD.lead);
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

test("only the panes the map opened beside itself count as its side", () => {
  const panes = [
    { pane: "map", mod: "agents-map", tab: "m", terminal: null },
    { pane: "new", tab: "m", terminal: "t1" }, { pane: "old", tab: "m", terminal: "t2" }, { pane: "his", tab: "m", terminal: "t3" },
    { pane: "back", tab: "m", terminal: "t4" }, { pane: "far", tab: "x", terminal: "t5" },
  ];
  const beside = map.besideArgv("/home/mods/agents-map", "t9");
  const terminals = [{ address: "t1", argv: beside }, { address: "t2", argv: ["/bin/cat"] }, { address: "t3", argv: ["/bin/zsh"] }, { address: "t4", argv: ["/bin/zsh"] }, { address: "t5", argv: beside }];
  assert.deepEqual(map.sidesOf(panes, terminals, "m", "back"), ["new", "old", "back"]);
  assert.deepEqual(map.sidesOf(panes, terminals, "m", null), ["new", "old"]);
  assert.deepEqual(map.sidesOf(panes, terminals, "m", "map"), ["new", "old"]);
});

test("a side pane counts as an agent's only while it runs that agent's viewer", () => {
  const argv = map.besideArgv("/home/mods/agents-map", "t9");
  const panes = [{ pane: "side", terminal: "t1" }, { pane: "map", terminal: null }];
  assert.equal(map.showsBeside(panes, [{ address: "t1", argv }], "side", "t9"), true);
  assert.equal(map.showsBeside(panes, [{ address: "t1", argv }], "side", "t8"), false);
  assert.equal(map.showsBeside(panes, [{ address: "t1", argv: ["/bin/zsh"] }], "side", "t9"), false);
  assert.equal(map.showsBeside(panes, [{ address: "t1", argv }], "gone", "t9"), false);
});
