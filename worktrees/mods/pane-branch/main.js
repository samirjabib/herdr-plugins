// A pane's header, for layouts that frame their panes:
//   { "tab": "active", "pane": { "header": { "content": { "mod": "pane-branch" } } } }
// Shows the program's icon (the app's program table), the agent's name or
// the terminal's title, the folder, and the agent's status; buttons split, zoom and close
// this pane. Props from the app: { pane, terminal }. Click: focus the pane.

import { View, div, svg, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { panes, focused, terminals, setShared, props, run, shared, theme, home, layout, exec, openOverlay, readTextFile } from "herdr";
import { worktreeOf, withAlpha, mainState, programInk } from "./model.js";

// Main's marker: the project's main checkout on main, where to update and orchestrate from.
const GOLD = "#c9a75a";

// Match the first visible tab frame, including the active child of a stack.
function paneFrame(node) {
  if (!node || node.hidden) return null;
  if (node.content?.tab && node.content.pane) return node.content.pane;
  let children = node.children ?? [];
  if (node.type === "stack") {
    const visible = children.filter(child => !child.hidden);
    children = [visible.find(child => child.id === node.active) ?? visible[0]];
  }
  for (const child of children) {
    const frame = paneFrame(child);
    if (frame) return frame;
  }
  return null;
}

function icon(p, size, color) {
  if (!p?.icon) return null;
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}

function folder(cwd) {
  if (!cwd) return "";
  const h = home();
  return cwd === h ? "~" : cwd.startsWith(h + "/") ? "~" + cwd.slice(h.length) : cwd;
}

export default class Pane extends View {
  init(_props, cx) {
    this.hovered = false;
    this.gitBranch = "";
    this.sleepRec = null; // agent-sleep's record of this pane's terminal, if any
    cx.timer.every(5000, (cx) => { this.refreshBranch(cx); this.refreshSleep(cx); });
    this.refreshBranch(cx);
    this.refreshSleep(cx);
  }

  // agent-sleep's record of this pane's terminal (sleeping.json), for the ☾.
  refreshSleep(cx) {
    const addr = this.me()?.terminal;
    if (!addr) return;
    cx.spawn(async (cx) => {
      let rec = null;
      // A read that fails (a write under way) keeps the last known state.
      try { rec = JSON.parse(await readTextFile(`${home()}/.config/herdr-app/agent-sleep/sleeping.json`))?.records?.[addr] ?? null; } catch { return; }
      const next = rec ? { state: rec.state, held: rec.held === true } : null;
      if (JSON.stringify(next) !== JSON.stringify(this.sleepRec)) { this.sleepRec = next; cx.notify(); }
    });
  }

  // The ☾: on a Claude pane, on hover, puts that one agent to sleep (agent-sleep's
  // sleep-terminal); one asleep from its ☾ shows it lit, and a click wakes it.
  moon(t, p) {
    const addr = p.terminal;
    const rec = this.sleepRec;
    const held = rec?.held === true && (rec.state === "asleep" || rec.state === "stopping");
    const claude = p.app === "claude-code" || p.program?.agent === true;
    // agent-sleep's commands name local terminals only (t…).
    if (!/^t[0-9a-z]+$/.test(addr ?? "") || (!held && !(claude && this.hovered && p.status !== "working" && p.status !== "blocked"))) return null;
    return div()
      .id(`ph-sleep-${p.pane}`)
      .flex_none()
      .p(3)
      .rounded(4)
      .text_color(held ? t.accent : t.dim)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .tooltip(held ? (rec.state === "stopping" ? "Going to sleep\u2026 click to wake it once it lands" : "Asleep: click to wake it") : "Sleep this agent (it stays asleep until you click \u263e again)")
      .on_click((_e, cx) => {
        cx.stop_propagation();
        run(`agent-sleep.${held ? "wake" : "sleep"}-terminal.${addr}`);
        this.sleepRec = held ? (rec.state === "stopping" ? { ...rec, held: false } : null) : { state: "stopping", held: true };
        cx.notify();
      })
      .child(svg("mods/agent-sleep/icons/moon.svg").size(12));
  }

  // panes()[i].branch can be empty for terminals; read it from git in the pane's live folder.
  refreshBranch(cx) {
    const p = this.me();
    // One git at a time per header: a slow one must not pile up behind the timer.
    if (!p?.cwd || this.reading) return;
    this.reading = true;
    cx.spawn(async (cx) => {
      let r = { code: 1, stdout: "" };
      try { r = await exec("git", ["branch", "--show-current"], { cwd: p.cwd, on: p.machine }); } catch {}
      this.reading = false;
      const next = r.code === 0 ? r.stdout.trim() : "";
      if (next !== this.gitBranch) { this.gitBranch = next; cx.notify(); }
    });
  }

  me() {
    const p = panes().find((x) => x.pane === props()?.pane);
    const side = shared("agents-map.side");
    const seen = focused();
    if (!p || side?.pane !== p.pane || (seen?.pane === p.pane && seen.shown !== side.terminal)) return p;
    const live = terminals().find((x) => x.address === side.terminal);
    return { ...p, title: side.title ?? p.title, cwd: side.cwd ?? p.cwd, program: live?.program ?? side.program ?? p.program, branch: null };
  }

  forgetSide(pane, cx) {
    const side = shared("agents-map.side"), seen = focused();
    if (side?.pane !== pane || seen?.pane !== pane || seen.shown === side.terminal || Date.now() - (side.at ?? 0) < 2000) return;
    cx.timer.after(0, () => setShared("agents-map.side", null));
  }

  button(t, id, icon, command, args) {
    return div()
      .id(id)
      .p(3)
      .rounded(4)
      .text_color(t.dim)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => {
        cx.stop_propagation();
        // A split starts in the focused terminal's folder, which may be another pane's:
        // focus this pane and open the split in its own live folder instead.
        if (command === "pane.split" && this.me()?.cwd) {
          run("pane.focus", { pane: args.pane });
          run("terminal.open", { place: args.direction, folder: this.me().cwd });
          return;
        }
        run(command, args);
      })
      .child(svg(`mods/pane-branch/${icon}.svg`).size(14));
  }

  render(cx) {
    const p = this.me();
    if (!p) return div();
    this.forgetSide(p.pane, cx);
    const background = p.program_background;
    const t = programInk(theme(), background);
    const name = ((p.program?.agent || p.program?.shell) && p.program.name) || (p.mod === "agents-map" ? "Agents map" : p.title) || p.program?.name || "shell";
    const pic = icon(p.program, 14, t.dim);
    const st = p.status;
    const wt = worktreeOf(p.cwd);
    const pane = p.pane;
    const main = mainState(wt, p.branch || this.gitBranch);
    return h_flex()
      .id(`pane-head-${pane}`)
      .size_full()
      .px(14)
      .gap(8)
      .items_center()
      .when(!background, el => el.bg(t.background))
      .text_size(12.5)
      .on_hover((hovered, cx) => { this.hovered = hovered; cx.notify(); })
      .on_click(() => run("pane.focus", { pane }))
      .when(Boolean(pic), (el) => el.child(pic))
      .child(div().flex_none().truncate().max_w(260).font_medium().text_color(t.foreground).child(name))
      .when(Boolean(wt), el => el.child(h_flex().flex_none().gap(4).items_center().max_w(320)
        .id(`ph-wt-${pane}`)
        .px(6).h(18).rounded(5).bg(withAlpha(t.accent, "1f"))
        .hover((s) => s.bg(withAlpha(t.accent, "3d")))
        .tooltip(`${folder(p.cwd)} · click to switch worktree`)
        .on_click((_e, cx) => {
          // Quick switcher: every checkout of this repo with its branch; picking one
          // focuses the pane already in it, else opens it as a split with Claude.
          cx.stop_propagation();
          openOverlay({ mod: "worktree-ws", kind: "dialog", width: 560, height: 480, props: { folder: p.cwd, action: "open" } });
        })
        .child(svg("mods/pane-branch/worktree.svg").size(12).flex_none().text_color(t.accent))
        .child(div().truncate().text_color(t.dim).child(wt?.project ?? ""))
        .child(div().text_color(t.dim).child("›"))
        .child(div().truncate().font_semibold().text_color(t.foreground).child(wt?.wt ?? ""))))
      .when(Boolean(p.branch || this.gitBranch), el => el.child(h_flex().flex_none().gap(4).items_center().max_w(240).text_color(t.accent)
        .child(svg("mods/pane-branch/git-branch.svg").size(12).flex_none())
        .child(div().truncate().child(p.branch || this.gitBranch))))
      .when(main === "live", el => el.child(div().id(`ph-main-${pane}`).flex_none().text_size(11).text_color(GOLD)
        .tooltip("Main checkout on main: update it here and make worktrees from it").child("\u2605")))
      .when(main === "off-main", el => el.child(div().id(`ph-main-${pane}`).flex_none().text_size(11).text_color(t.blocked)
        .tooltip("Main checkout, but not on main: switch it back before updating").child("\u26a0")))
      .when(!wt && Boolean(p.cwd), el => el.child(div().flex_none().max_w(280).truncate().text_color(t.dim).child(folder(p.cwd))))
      .when(p.zoomed, el => el.child(h_flex().id(`ph-zoomed-${pane}`).flex_none().h(20).px(7).gap(5).items_center().rounded(6)
        .bg(withAlpha(t.accent, "24")).text_size(11).font_medium().text_color(t.accent).cursor_pointer()
        .hover(s => s.bg(withAlpha(t.accent, "38"))).tooltip("Show all panes")
        .on_click((_e, cx) => { cx.stop_propagation(); run("pane.zoom", { pane }); })
        .child(svg("mods/pane/unzoom.svg").size(12))
        .child(`Zoomed · ${panes().filter(o => o.tab === p.tab).length} panes`)))
      .child(div().flex_1())
      .when(Boolean(this.moon(t, p)), el => el.child(this.moon(t, p)))
      .when(st === "working", el => el.child(svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900)))
      .when(st === "blocked", el => el.child(div().flex_none().px(6).h(18).flex().items_center().rounded(5).bg(withAlpha(t.blocked, "26")).text_size(10.5).font_semibold().text_color(t.blocked).child("Needs you")))
      .when(st === "done", el => el.child(div().size(7).flex_none().rounded(4).bg(t.done)))
      .when(this.hovered, el => el
        .child(this.button(t, `ph-r-${pane}`, "split-right", "pane.split", { direction: "right", pane }))
        .child(this.button(t, `ph-d-${pane}`, "split-down", "pane.split", { direction: "down", pane }))
        .child(this.button(t, `ph-z-${pane}`, p.zoomed ? "unzoom" : "zoom", "pane.zoom", { pane }))
        .child(this.button(t, `ph-x-${pane}`, "close", "pane.close", { pane })));
  }
}
