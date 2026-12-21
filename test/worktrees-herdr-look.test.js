import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { programInk } from "../worktrees/mods/pane-branch/model.js";
import { agentsHeading } from "../worktrees/mods/agents-tree/model.js";

const layout = JSON.parse(readFileSync(new URL("../worktrees/layouts/collie-sheeps.json", import.meta.url), "utf8"));

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const hit = find(child, id);
    if (hit) return hit;
  }
  return null;
}

function mods(node, out = []) {
  if (node?.content?.mod) out.push(node.content.mod);
  for (const child of node?.children ?? []) mods(child, out);
  return out;
}

test("collie-sheeps holds the panes and the right panel in one rounded sheet on the chrome", () => {
  assert.equal(layout.background, "chrome");
  const sheet = find(layout, "sheet");
  assert.ok(sheet, "no sheet node");
  assert.equal(sheet.background, "background");
  assert.deepEqual(sheet.corners?.radii, [11, 11, 11, 11]);
  assert.ok(find(sheet, "main"), "main is outside the sheet");
  assert.ok(find(sheet, "panel"), "panel is outside the sheet");
});

test("collie-sheeps panes: 1 px gaps, veil, no lone focus line, a 32 px header painted with the program", () => {
  const pane = find(layout, "main").content.pane;
  assert.equal(pane.gap, 1);
  assert.equal(pane.veil, 0.15);
  assert.equal(pane.focus_lone, false);
  assert.equal(pane.lone, true);
  assert.equal(pane.header.content.mod, "pane-branch");
  assert.equal(pane.header.program_background, true);
  assert.equal(pane.header.height, 32);
});

test("collie-sheeps embeds Files and Changes bare", () => {
  assert.deepEqual(find(layout, "files").content, { mod: "files-ws", props: { bare: true } });
  assert.deepEqual(find(layout, "changes").content, { mod: "changes-ws", props: { bare: true } });
});

test("collie-sheeps has no status row: workspace-status is gone, the work column ends in an 8 px margin", () => {
  assert.equal(find(layout, "status"), null);
  assert.ok(!mods(layout).includes("workspace-status"));
  assert.equal(find(layout, "work-bottom")?.size?.px, 8);
});

test("collie-sheeps keeps its own sidebar and tab bar", () => {
  const used = mods(layout);
  for (const mod of ["workspace-chrome", "spaces-ws", "agents-tree", "tabs-level"]) assert.ok(used.includes(mod), mod);
  assert.deepEqual(layout.link_handlers, ["org-links"]);
});

test("collie-sheeps offers Herdr's pane gaps option, off by default", () => {
  const gaps = layout.options?.pane_gaps;
  assert.equal(gaps?.kind, "choice");
  assert.equal(gaps.default, "off");
  assert.deepEqual(gaps.choices.map((c) => c.value), ["off", "4", "8", "12"]);
  for (const v of ["4", "8", "12"]) assert.equal(gaps.set[v].main.content.pane.gap, Number(v));
});

test("programInk: dark ink on a light program, light ink on a dark one, the theme kept otherwise", () => {
  const theme = { foreground: "#abb2bf", dim: "#5c6370", border: "#3e4451" };
  const light = programInk(theme, "#ffffff");
  assert.equal(light.foreground, "#000000");
  assert.equal(light.border, "#3e4451");
  const dark = programInk(theme, "#000000");
  assert.equal(dark.foreground, "#ffffff");
  assert.equal(dark.accent, "#ffffff");
  assert.equal(programInk(theme, null), theme);
});

test("agentsHeading: how many agents and how many need you", () => {
  assert.deepEqual(agentsHeading([]), { count: 0, needs: null });
  assert.deepEqual(agentsHeading([{ status: "working" }, { status: "idle" }]), { count: 2, needs: null });
  assert.deepEqual(agentsHeading([{ status: "blocked" }, { status: "idle" }]), { count: 2, needs: "1 needs you" });
  assert.deepEqual(agentsHeading([{ status: "blocked" }, { status: "blocked" }]), { count: 2, needs: "2 need you" });
});

test("agentsHeading counts only the organization the switcher shows", () => {
  const list = [
    { status: "blocked", cwd: "/Users/me/mac-workspace/cs/site/main" },
    { status: "idle", cwd: "/Users/me/mac-workspace/personal" },
    { status: "working", cwd: "/Users/me/mac-workspace/personal/notes/worktrees/x" },
  ];
  assert.deepEqual(agentsHeading(list, "personal"), { count: 2, needs: null });
  assert.deepEqual(agentsHeading(list, "cs"), { count: 1, needs: "1 needs you" });
  assert.deepEqual(agentsHeading(list, "all"), { count: 3, needs: "1 needs you" });
});

test("collie-sheeps offers Herdr's Look options: sidebar button, space marks and helpers, keeping today's look by default", () => {
  const o = layout.options ?? {};
  assert.deepEqual(o.sidebar_button?.choices.map(c => c.value), ["rail", "hide"]);
  assert.equal(o.sidebar_button.default, "rail");
  assert.deepEqual(o.space_marks?.choices.map(c => c.value), ["number", "letter"]);
  assert.equal(o.space_marks.default, "number");
  assert.deepEqual(o.helpers?.choices.map(c => c.value), ["folded", "show"]);
  assert.equal(o.helpers.default, "folded");
  assert.ok(o.pane_gaps, "pane_gaps is gone");
});

test("helpersShown: the person's own fold wins, else the Helpers option, folded by default", async () => {
  const { helpersShown } = await import("../worktrees/mods/agents-tree/model.js");
  assert.equal(helpersShown(undefined, undefined), false);
  assert.equal(helpersShown(undefined, "folded"), false);
  assert.equal(helpersShown(undefined, "show"), true);
  assert.equal(helpersShown(false, "show"), false);
  assert.equal(helpersShown(true, "folded"), true);
});

test("railMark: the space's number, or its first letter (a leading emoji whole) with Letter", async () => {
  const { railMark } = await import("../worktrees/mods/spaces-ws/model.js");
  assert.equal(railMark("shop", 0, undefined), "1");
  assert.equal(railMark("shop", 2, "number"), "3");
  assert.equal(railMark("shop", 2, "letter"), "S");
  assert.equal(railMark("  notes", 0, "letter"), "N");
  assert.equal(railMark("🚀 launch", 0, "letter"), "🚀");
  assert.equal(railMark("", 4, "letter"), "5");
});

test("railMark keeps a joined or skin-toned emoji whole", async () => {
  const { railMark } = await import("../worktrees/mods/spaces-ws/model.js");
  assert.equal(railMark("👩‍💻 dev", 0, "letter"), "👩‍💻");
  assert.equal(railMark("👍🏽 ok", 0, "letter"), "👍🏽");
});
