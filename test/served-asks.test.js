import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as served from "../worktrees/mods/agents-tree/asks.js";
import * as tree from "../worktrees/mods/agents-tree/model.js";
import * as map from "../worktrees/mods/agents-map/model.js";

const WS = "/Users/x/mac-workspace";
const ask = (org, n, more = {}) => ({ id: `${org}:${n}`, org, type: "needs-ok", terminal: `t${n}`, ts: n, text: `Question ${n}?`, from: `w${n}`, ...more });
const answer = (body, code = 0) => ({ code, stdout: typeof body === "string" ? body : JSON.stringify(body), stderr: "" });
const ledger = (byOrg) => async (_cmd, args) => {
  const org = /\/asks\?org=(\w+)$/.exec(args.at(-1))[1];
  const got = byOrg[org];
  if (got instanceof Error) throw got;
  return got ?? answer({ org, open: [], overtaken: [] });
};
const source = (mod, file) => readFileSync(new URL(`../worktrees/mods/${mod}/${file}`, import.meta.url), "utf8");

test("tree and map read the list with the same code", () => {
  assert.equal(source("agents-map", "asks.js"), source("agents-tree", "asks.js"));
  for (const mod of ["agents-tree", "agents-map"]) for (const file of ["main.js", "model.js"]) {
    assert.ok(!source(mod, file).includes("bin/ws\" asks"), `${mod}/${file}`);
    assert.ok(!source(mod, file).includes("needs-ok"), `${mod}/${file}`);
  }
});

test("the list is every open ask the ledger serves, of each org asked for, and none it calls overtaken", async () => {
  const exec = ledger({
    cs: answer({ org: "cs", open: [ask("cs", 1)], overtaken: [ask("cs", 2, { why: "its ticket is done" })] }),
    personal: answer({ org: "personal", open: [ask("personal", 3), ask("personal", 4)], overtaken: [] }),
  });
  const got = await served.readAsks(exec, ["cs", "ag", "personal"], null);
  assert.deepEqual(got.items.map((i) => i.id), ["cs:1", "personal:3", "personal:4"]);
  assert.deepEqual(got.unread, []);
});

test("only the orgs asked for are read", async () => {
  const urls = [];
  await served.readAsks(async (_c, args) => { urls.push(args.at(-1)); return answer({ open: [], overtaken: [] }); }, ["cs"], null);
  assert.deepEqual(urls, ["http://127.0.0.1:4319/asks?org=cs"]);
});

test("an org answers only for itself: a row of another org in its list is left out", async () => {
  const got = await served.readAsks(ledger({ cs: answer({ open: [ask("cs", 1), ask("ag", 2)], overtaken: [] }) }), ["cs"], null);
  assert.deepEqual(got.items.map((i) => i.id), ["cs:1"]);
});

test("an org that cannot be read is named, keeps what it said last, and hides no other org", async () => {
  const last = { items: [ask("ag", 7), ask("cs", 1)], unread: [] };
  for (const broken of [answer("", 7), answer("not json"), answer({ error: "the store is locked" }), answer({ open: {} }), new Error("timed out")]) {
    const got = await served.readAsks(ledger({ ag: broken, cs: answer({ open: [ask("cs", 9)], overtaken: [] }) }), ["cs", "ag"], last);
    assert.deepEqual(got.items.map((i) => i.id), ["cs:9", "ag:7"]);
    assert.deepEqual(got.unread, ["ag"]);
  }
});

test("the view says what it could not read, and says nothing only when it read it all", () => {
  const label = { cs: "CS", ag: "AG", personal: "Personal" };
  const said = (unread, org = "all") => served.unreadText({ items: [], unread }, org, label);
  assert.equal(said([]), null);
  assert.equal(said(["ag"]), "Can't read what waits on you in AG");
  assert.equal(said(["cs", "ag"]), "Can't read what waits on you in CS, AG");
  assert.equal(said(["cs", "ag", "personal"]), "Can't read what waits on you");
  assert.equal(said(["ag"], "ag"), "Can't read what waits on you");
  assert.equal(said(["ag"], "cs"), null);
  assert.equal(served.unreadText(null, "all", label), "Reading what waits on you…");
});

test("a view of one org gets only that org's asks", () => {
  const items = [ask("cs", 1), ask("ag", 2), ask("personal", 3)];
  assert.deepEqual(served.asksIn(items, "ag").map((i) => i.id), ["ag:2"]);
  assert.deepEqual(served.asksIn(items, "all").map((i) => i.id), ["cs:1", "ag:2", "personal:3"]);
});

test("an ask whose session was replaced shows on the one agent now in its worktree", () => {
  const at = (address, org, place, dir = "") => ({ address, status: "idle", cwd: `${WS}/${org}/shop/worktrees/${place}${dir}` });
  const moved = (items, agents) => served.seated(items, agents).map((i) => [i.terminal, Boolean(i.moved)]);
  const gone = ask("cs", 1, { from: "fix" });
  assert.deepEqual(moved([gone], [at("n", "cs", "fix")]), [["n", true]]);
  assert.deepEqual(moved([gone], [at("t1", "cs", "other"), at("n", "cs", "fix")]), [["t1", false]]);
  assert.deepEqual(moved([gone], [at("n", "ag", "fix")]), [["t1", false]]);
  assert.deepEqual(moved([gone], [at("n", "cs", "fix"), at("m", "cs", "fix")]), [["t1", false]]);
  assert.deepEqual(moved([gone], [at("n", "cs", "fix", "/src")]), [["t1", false]]);
  assert.deepEqual(moved([ask("cs", 1, { from: "" })], [at("n", "cs", "fix")]), [["t1", false]]);
});

test("an agent that works still waits on you while its question is open", () => {
  const agents = [{ address: "t1", status: "working" }];
  for (const model of [tree, map]) assert.equal(model.waitingOf([ask("cs", 1)], agents).get("t1").question, "Question 1?");
});

test("a question that moved to another session is answered there, never from the card", () => {
  const item = ask("cs", 1, { terminal: "n", moved: true });
  assert.equal(map.askOf([item], "n").here, false);
  assert.equal(map.askOf([{ ...item, moved: undefined }], "n").here, true);
  assert.equal(map.skillStop([item], "n"), null);
});
