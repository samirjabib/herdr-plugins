import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = (mod) => readFileSync(new URL(`../worktrees/mods/${mod}/main.js`, import.meta.url), "utf8");

for (const mod of ["files-ws", "changes-ws"]) {
  test(`${mod} carries Herdr's 2026-12-03 panel refresh: one shared git status scan, throttled watch, bare mode`, () => {
    const s = source(mod);
    assert.match(s, /Symbol\.for\("herdr\.repoStatus\.v2"\)/);
    assert.match(s, /refreshIfDue\(cx\)/);
    assert.match(s, /window\(\)\?\.active === false/);
    assert.match(s, /props\(\)\?\.bare === true/);
    assert.doesNotMatch(s, /cx\.timer\.every\(10000/);
  });

  test(`${mod} keeps its worktree row and its own icon paths`, () => {
    const s = source(mod);
    assert.match(s, /worktreeRow\(t, cx\)/);
    assert.match(s, /from "\.\/model\.js"/);
    assert.match(s, new RegExp(`mods/${mod}/worktree\\.svg`));
    assert.doesNotMatch(s, /svg\(`?"?mods\/(files|changes)\//);
  });
}

test("files-ws joins paths under a root that ends in a slash", () => {
  assert.match(source("files-ws"), /const under = \(root, path\)/);
});

test("changes-ws sizes diff rows from the font size", () => {
  const s = source("changes-ws");
  assert.match(s, /rowHeight\(size\)/);
  assert.match(s, /displayColumns/);
});
