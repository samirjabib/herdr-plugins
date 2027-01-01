import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { agents, terminals, panes, focused, run, theme, shared, setShared, settings, appHome, exec, readTextFile, openOverlay, props, checking } from "herdr";
import { CARD, besideArgv, chart, fit, forest, needsOf, orchOf, orgOfDir, projectOf, showsBeside, sidesOf, solid, stepOf, stepTo, strokes, waitingOf, workOf, worktreeOf } from "./model.js";
import { readSession, renderPanel } from "./panel.js";

const LEAD = { workspace: "Boss", cs: "CS lead", ag: "AG lead", personal: "Personal lead" };
const SEAT = { workspace: "Workspace", cs: "CS", ag: "AG", personal: "Personal", other: "Other" };
const STATUS = { working: "Working", blocked: "Needs you", done: "Done", idle: "Idle" };
const PAD = 32;
const yellowOf = (t) => t.warning ?? t.ansi3 ?? t.blocked;
const dotOf = (t, status) => (status === "working" ? t.accent : t[status] ?? t.idle);
const clean = (s) => (s ?? "").replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}]+/u, "").replace(/^\[ [!.] \] /, "").trim();

function ago(ms) {
  const m = Math.floor(ms / 60000);
  if (m < 1) return "<1m";
  if (m < 60) return `${m}m`;
  return m < 1440 ? `${Math.floor(m / 60)}h` : `${Math.floor(m / 1440)}d`;
}

export default class AgentsMap extends View {
  init(_props, cx) {
    this.work = {};
    this.asks = [];
    this.steps = new Map();
    this.helpers = new Map();
    this.drawn = new Set();
    this.joined = new Set();
    this.size = null;
    this.zoom = null;
    this.picked = null;
    this.asked = shared("agents-map.open")?.at ?? 0;
    if (checking()) return;
    if (props()?.session) {
      cx.spawn((cx) => readSession(this, cx));
      cx.timer.every(5000, (cx) => cx.spawn((cx) => readSession(this, cx)));
      return;
    }
    cx.timer.after(0, (cx) => this.alone(cx));
    cx.spawn((cx) => this.refresh(cx));
    cx.timer.every(15000, (cx) => cx.spawn((cx) => this.refresh(cx)));
  }

  list() {
    const listed = new Map(agents().map((a) => [a.address, a]));
    const shownIn = new Map(panes().filter((p) => p.terminal).map((p) => [p.terminal, p]));
    return terminals().filter((x) => x.state === "live" && !x.address.includes("/") && (listed.has(x.address) || x.program?.agent)).map((x) => {
      const a = listed.get(x.address);
      const raw = a?.status ?? x.status;
      const title = clean(a?.title ?? x.title);
      const telling = title && title !== x.address && title !== (a ?? x).program?.name && !/^[~/]/.test(title);
      return { address: x.address, name: x.name ?? null, cwd: shownIn.get(x.address)?.cwd ?? x.cwd, requester: x.labels?.["mw.requester"] ?? null,
        pid: x.pid ?? null, inPane: shownIn.has(x.address), status: raw === "error" ? "blocked" : STATUS[raw] ? raw : "idle", since: a?.since ?? null, app: a?.app ?? x.app ?? x.program?.key ?? null,
        title: telling ? title : x.name ?? (a ?? x).program?.name ?? x.address };
    });
  }

  async refresh(cx) {
    if (this.reading) return;
    this.reading = true;
    try {
      const org = shared("spaces.org") ?? "all";
      const list = this.list().filter((a) => org === "all" || orgOfDir(a.cwd) === org);
      const before = JSON.stringify([this.work, this.asks, [...this.steps], [...this.helpers]]);
      const orgs = new Set(list.map((a) => projectOf(a.cwd)?.org).filter(Boolean));
      const work = {};
      for (const o of orgs) {
        const r = await exec("/bin/zsh", ["-c", '"$HOME/.local/bin/collie-ledger" ticket work --org "$1"', "work", o]).catch(() => null);
        try { work[o] = r?.code === 0 ? JSON.parse(r.stdout) : this.work[o] ?? []; } catch { work[o] = this.work[o] ?? []; }
      }
      this.work = work;
      const r = await exec("/bin/zsh", ["-c", '"$HOME/mac-workspace/bin/ws" asks --json']).catch(() => null);
      if (r?.code === 0) try { this.asks = (JSON.parse(r.stdout)?.items ?? []).filter((i) => org === "all" || i.org === org); } catch {}
      const steps = new Map();
      for (const a of list) {
        const p = projectOf(a.cwd), place = worktreeOf(a.cwd);
        if (!p || !place) continue;
        const step = stepOf(await readTextFile(`${p.base}/worktrees/${place}/odd/tasks/${place}.md`).catch(() => null));
        if (step) steps.set(a.address, step);
      }
      this.steps = steps;
      const byPid = new Map(list.filter((a) => a.pid).map((a) => [String(a.pid), a.address]));
      const h = byPid.size ? await exec("/usr/bin/python3", [`${appHome()}/mods/agents-map/helpers.py`, ...byPid.keys()]).catch(() => null) : null;
      if (h?.code === 0) try { this.helpers = new Map(Object.entries(JSON.parse(h.stdout)).map(([pid, found]) => [byPid.get(pid), found])); } catch {}
      this.readOrg = org;
      if (JSON.stringify([this.work, this.asks, [...this.steps], [...this.helpers]]) !== before || (shared("spaces.org") ?? "all") !== org) cx.notify();
    } finally { this.reading = false; }
  }

  sides(tab) {
    return sidesOf(panes(), terminals(), tab, shared("agents-map.side")?.pane);
  }

  alone(cx) {
    this.picked = null;
    const maps = new Set(panes().filter((p) => p.mod === "agents-map").map((p) => p.tab));
    for (const tab of maps) for (const pane of this.sides(tab)) run("pane.close", { pane });
    cx.notify();
  }

  open(address, cx) {
    this.picked = address;
    cx.notify();
    if (this.opening) return;
    this.opening = true;
    cx.spawn(async (cx) => {
      try {
        let shown = null;
        while (this.picked && this.picked !== shown) {
          shown = this.picked;
          if (!(await this.beside(shown, cx))) return;
        }
      } finally { this.opening = false; }
    });
  }

  async beside(address, cx) {
    const tab = focused()?.tab;
    const here = () => panes().filter((p) => p.tab === tab);
    const mine = here().find((p) => p.mod === "agents-map");
    if (!mine) return false;
    const old = this.sides(tab);
    const a = this.list().find((x) => x.address === address);
    if (!a) { this.alone(cx); return false; }
    const same = old.find((pane) => showsBeside(panes(), terminals(), pane, address));
    if (same) {
      run("pane.focus", { pane: same });
      await cx.sleep(50);
      if (!focused()?.shown) return true;
    }
    const before = new Set(here().map((p) => p.pane));
    run("pane.split", { direction: "right", pane: old[0] ?? mine.pane, argv: besideArgv(`${appHome()}/mods/agents-map`, address) });
    let side = null;
    for (let i = 0; i < 40 && !side; i += 1) {
      await cx.sleep(50);
      side = here().find((p) => !before.has(p.pane) && p.terminal)?.pane ?? null;
    }
    if (!side) return false;
    const program = terminals().find((x) => x.address === address)?.program;
    setShared("agents-map.side", { pane: side, terminal: address, title: a.title, cwd: a.cwd, program });
    for (const pane of old) run("pane.close", { pane });
    run("pane.focus", { pane: side });
    return true;
  }

  reveal(ids, cx) {
    const fresh = ids.filter((id) => !this.drawn.has(id));
    if (!fresh.length || this.revealing) return;
    this.revealing = true;
    cx.timer.after(40, (cx) => {
      this.revealing = false;
      for (const id of fresh) this.drawn.add(id);
      cx.notify();
      cx.timer.after(4000, (cx) => {
        for (const id of fresh) this.joined.add(id);
        cx.notify();
      });
    });
  }

  thread(t, th, s, order, color, waits) {
    const on = this.drawn.has(th.to);
    const still = this.joined.has(th.to);
    const line = strokes(th.points.map(([x, y]) => [x + PAD, y + PAD]), { scale: s, delay: order });
    const id = `th-${still ? "still-" : ""}${th.to}`;
    const bars = line.bars.map((b, i) => {
      const flat = b.grow === "left" || b.grow === "right";
      const prop = flat ? "width" : "height";
      const move = { duration: b.ms, delay: b.delay, easing: "linear" };
      return div().id(`${id}-b${i}`).absolute().bg(color)
        .left(!on && b.grow === "left" ? b.x + b.w : b.x).top(b.y)
        .w(!on && flat ? 0 : b.w).h(!on && !flat ? 0 : b.h)
        .when(!still, (el) => el.transition(prop, move)).when(!still && b.grow === "left", (el) => el.transition("left", move));
    });
    const corners = line.corners.map((c, i) => div().id(`${id}-c${i}`).absolute().left(c.x).top(c.y).w(c.size).h(c.size).border_color(color)
      .when(c.side === "left", (el) => el.border_l(CARD.line)).when(c.side === "right", (el) => el.border_r(CARD.line))
      .when(c.edge === "top", (el) => el.border_t(CARD.line)).when(c.edge === "bottom", (el) => el.border_b(CARD.line))
      .when(c.side === "left" && c.edge === "top", (el) => el.rounded_tl(c.r)).when(c.side === "right" && c.edge === "top", (el) => el.rounded_tr(c.r))
      .when(c.side === "left" && c.edge === "bottom", (el) => el.rounded_bl(c.r)).when(c.side === "right" && c.edge === "bottom", (el) => el.rounded_br(c.r))
      .opacity(on ? 1 : 0).when(!still, (el) => el.transition("opacity", { duration: 60, delay: c.delay })));
    const knot = div().id(`${id}-k`).absolute().left(line.tip[0] - 4).top(line.tip[1] - 4).size(8).rounded(4).bg(color)
      .opacity(on ? 1 : 0).when(!still, (el) => el.transition("opacity", { duration: 160, delay: line.end }));
    return { end: line.end, els: [...bars, ...corners, waits && still ? knot.loop("opacity", { from: 0.35, to: 1, period: 1600 }) : knot] };
  }

  card(t, c, node, s, delay, waiting) {
    const a = node.agent;
    const amber = yellowOf(t);
    const px = (n) => n * s;
    const base = div().id(`card-${c.id}`).absolute().left(px(c.x + PAD)).top(px(c.y + PAD)).w(px(c.w)).h(px(c.h)).rounded(px(10)).border(1)
      .px(px(14)).py(px(11)).overflow_hidden()
      .opacity(this.drawn.has(c.id) ? 1 : 0).when(!this.joined.has(c.id), (el) => el.transition("opacity", { duration: 220, delay }));
    if (node.helper) {
      const h = node.helper;
      return base.py(0).rounded(px(8)).cursor_pointer().bg(t.background).border_color(t.border).hover((el) => el.bg(t.hover))
        .tooltip(`Helper: ${h.title}`)
        .on_click((_e, cx) => this.open(h.address, cx))
        .child(h_flex().size_full().gap(px(7)).items_center().text_size(px(12))
          .child(div().size(px(6)).rounded(px(3)).flex_none().bg(dotOf(t, h.status)))
          .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(h.title)));
    }
    if (!a) {
      return base.bg(t.surface).border_color(t.border).child(v_flex().gap(px(4)).child(div().text_size(px(13.5)).font_medium().text_color(t.muted).child(SEAT[node.seat] ?? node.seat))
        .child(div().text_size(px(12.5)).text_color(t.dim).child(node.seat === "other" ? "Outside the orgs" : "No lead running")));
    }
    const wait = waiting.get(a.address);
    const seat = orchOf(a.name);
    const job = workOf(a.cwd, this.work);
    const step = this.steps.get(a.address);
    const color = wait ? amber : dotOf(t, a.status);
    const since = a.since ? ` ${ago(Date.now() - a.since)}` : "";
    const line = wait ? ["Asks you:", wait.question] : [step?.name ?? `${STATUS[a.status]}${since}`, step ? `Step ${step.at} of ${step.of}` : null];
    return base.cursor_pointer().bg(this.picked === a.address ? t.selected : t.surface)
      .border_color(wait ? amber : this.picked === a.address ? t.accent : t.border)
      .hover((el) => el.bg(t.hover))
      .tooltip([a.title, ...line.filter(Boolean), "Click to open its terminal beside the map, ⋯ for its details"].join("\n"))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => this.open(a.address, cx))
      .child(v_flex().size_full().gap(px(4))
        .when(Boolean(job.project), (el) => el.child(h_flex().h(px(18)).gap(px(8)).items_center().text_size(px(12))
          .child(div().flex_1().min_w(0).truncate().font_medium().text_color(t.muted).child(job.project))
          .when(Boolean(job.ticket), (row) => row.child(div().flex_none().max_w(px(110)).truncate().px(px(7)).rounded(px(5)).bg(t.raised).text_size(px(11.5)).text_color(t.foreground).child(job.ticket)))))
        .child(h_flex().gap(px(7)).items_center()
          .child(div().size(px(8)).rounded(px(4)).flex_none().bg(color))
          .child(div().flex_1().min_w(0).truncate().text_size(px(13.5)).font_medium().text_color(t.foreground).child(seat ? LEAD[seat] : a.title)))
        .child(div().truncate().text_size(px(12.5)).text_color(wait ? amber : t.muted).child(line[0]))
        .when(Boolean(line[1]), (el) => el.child(div().truncate().text_size(px(12.5)).text_color(wait ? amber : t.dim).child(line[1])))
        .when(Boolean(job.pr), (el) => el.child(h_flex().id(`pr-${a.address}`).absolute().right(px(40)).bottom(px(9)).gap(px(4)).items_center().text_size(px(12)).text_color(t.muted)
          .hover((x) => x.text_color(t.foreground)).tooltip(job.pr.url)
          .on_click((_e, cx) => { cx.stop_propagation(); exec("/bin/zsh", ["-c", '"$HOME/mac-workspace/bin/ws" open "$1"', "open", job.pr.url], { cwd: a.cwd }).catch(() => null); })
          .child(svg("mods/agents-map/pr.svg").size(px(12)).flex_none()).child(`#${job.pr.number}`)))
        .child(div().id(`more-${a.address}`).absolute().right(px(8)).bottom(px(6)).px(px(6)).rounded(px(5)).text_size(px(14)).text_color(t.muted)
          .hover((x) => x.bg(t.raised).text_color(t.foreground)).tooltip("What it does now, its ODD and skills to run")
          .on_click((_e, cx) => { cx.stop_propagation(); this.details(a, job, wait); }).child("⋯")));
  }

  details(a, job, wait) {
    const seat = orchOf(a.name);
    openOverlay({ mod: "agents-map", kind: "dialog", width: 580, height: 620, props: { session: { address: a.address, cwd: a.cwd, title: seat ? LEAD[seat] : a.title,
      status: STATUS[a.status], claude: a.app === "claude-code" || a.app === "claude", question: wait?.question ?? null, project: job.project, ticket: job.ticket, pr: job.pr } } });
  }

  moveBar(t, order, needs) {
    const waits = order.filter((id) => needs.has(id));
    const at = order.indexOf(this.picked);
    const go = (id, label, tip, to) => div().id(id).px(7).h(22).rounded(5).flex().items_center().text_color(t.muted).cursor_pointer().tooltip(tip)
      .hover((el) => el.bg(t.hover).text_color(t.foreground)).on_click((_e, cx) => { const next = to(); if (next) this.open(next, cx); }).child(label);
    const bar = () => h_flex().p(3).gap(2).items_center().rounded(8).border(1).border_color(t.border).bg(t.surface).text_size(12);
    return h_flex().absolute().left(14).bottom(14).gap(8).items_center()
      .child(bar().child(go("move-back", "‹", "Previous agent", () => stepTo(order, this.picked, -1)))
        .child(div().px(4).text_color(t.muted).child(at < 0 ? `${order.length} agents` : `${at + 1} of ${order.length}`))
        .child(go("move-on", "›", "Next agent", () => stepTo(order, this.picked, 1))))
      .when(waits.length > 0, (el) => el.child(bar().border_color(yellowOf(t))
        .child(go("move-waiting", `${waits.length} ${waits.length === 1 ? "waits" : "wait"} on you`, "Open the next one that waits on you", () => stepTo(waits, this.picked, 1)).text_color(yellowOf(t)).font_medium())));
  }

  zoomBar(t, s) {
    const button = (id, label, to) => div().id(id).px(7).h(22).rounded(5).flex().items_center().text_color(t.muted).cursor_pointer()
      .hover((el) => el.bg(t.hover).text_color(t.foreground)).on_click((_e, cx) => { this.zoom = to; cx.notify(); }).child(label);
    const step = (d) => Math.max(0.4, Math.min(1.6, Math.round((s + d) * 10) / 10));
    return h_flex().absolute().right(14).bottom(14).p(3).gap(2).items_center().rounded(8).border(1).border_color(t.border).bg(t.surface).text_size(12)
      .child(button("zoom-out", "−", step(-0.1))).child(div().w(40).text_center().text_color(t.muted).child(`${Math.round(s * 100)}%`))
      .child(button("zoom-in", "+", step(0.1))).child(button("zoom-fit", "Fit", null));
  }

  render(cx) {
    const t = theme();
    if (props()?.session) return renderPanel(this, t, yellowOf(t));
    const asked = shared("agents-map.open");
    if (asked?.at > this.asked) {
      this.asked = asked.at;
      cx.timer.after(0, (cx) => this.open(asked.address, cx));
    }
    const root = div().id("agents-map").relative().size_full().bg(t.background).on_size_change((size, cx) => {
      const z = settings().zoom ?? 1;
      this.size = { width: size.width / z, height: size.height / z };
      cx.notify();
    });
    if (!this.size) return root;
    const org = shared("spaces.org") ?? "all";
    const list = this.list();
    const waiting = needsOf(waitingOf(this.asks, list), list);
    const roots = forest(list, terminals(), org, this.helpers, waiting);
    if (!roots.length) return root.child(div().size_full().flex().items_center().justify_center().text_size(13).text_color(t.dim).child("No agents running. They show up here when they start."));
    const room = { width: this.size.width - PAD * 2, height: this.size.height - PAD * 2 };
    const drawing = chart(roots, room);
    const s = this.zoom ?? fit(drawing, room);
    const nodes = new Map();
    const walk = (n) => { nodes.set(n.id, n); n.kids.forEach(walk); };
    roots.forEach(walk);
    const kids = Map.groupBy(drawing.threads, (th) => th.from);
    const ready = new Map();
    const threads = [];
    const amber = yellowOf(t);
    const quiet = solid(t.input, t.background);
    const grow = (id, delay) => {
      ready.set(id, delay);
      for (const th of kids.get(id) ?? []) {
        const waits = waiting.has(th.to);
        const drawnThread = this.thread(t, th, s, this.joined.has(id) ? 0 : delay + 120, waits ? amber : quiet, waits);
        threads.push({ waits, els: drawnThread.els });
        grow(th.to, drawnThread.end);
      }
    };
    roots.forEach((r) => grow(r.id, 0));
    if (this.readOrg && this.readOrg !== org && !this.reading && !this.catching) {
      this.catching = true;
      cx.timer.after(0, (cx) => { this.catching = false; cx.spawn((cx) => this.refresh(cx)); });
    }
    this.reveal([...nodes.keys()], cx);
    threads.sort((a, b) => a.waits - b.waits);
    const w = (drawing.w + PAD * 2) * s, h = (drawing.h + PAD * 2) * s;
    return root
      .child(div().id("map-scroll").size_full().overflow_scroll()
        .child(h_flex().min_w_full().min_h_full().items_center().justify_center()
          .child(div().relative().flex_none().w(w).h(h).children(threads.flatMap((x) => x.els))
            .children(drawing.cards.map((c) => this.card(t, c, nodes.get(c.id), s, ready.get(c.id) ?? 0, waiting))))))
      .child(this.moveBar(t, [...nodes.values()].filter((n) => n.agent).map((n) => n.id), waiting))
      .child(this.zoomBar(t, s));
  }
}
