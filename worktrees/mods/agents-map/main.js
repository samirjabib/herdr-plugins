import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, ScrollHandle } from "gpui-base";
import { agents, terminals, panes, theme, shared, settings, appHome, exec, readTextFile, checking } from "herdr";
import { BOX, board, cardHeight, cardPlace, entries, fit, layout, nameOf, needsOf, orderOf, orgOfDir, projectOf, solid, spotOf, stepOf, stepTo, strokes, ticketHeight, waitingOf, worktreeOf } from "./model.js";
import { ASK_ORGS, asksIn, readAsks, seated, unreadText } from "./asks.js";
import { ROLE_ICON, answer, readSession, renderCard } from "./panel.js";

const ORG = { workspace: "Boss", cs: "CS", ag: "AG", personal: "Personal", other: "Outside the orgs" };
const STATUS = { working: "Working", blocked: "Needs you", done: "Done", idle: "Idle" };
const PAD = 28;
const LINE = 2;
const ICON = (name) => `mods/agents-map/${name}.svg`;
const yellowOf = (t) => t.warning ?? t.ansi3 ?? t.blocked;
const dotOf = (t, status) => (status === "working" ? t.accent : t[status] ?? t.idle);
const clean = (s) => (s ?? "").replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}]+/u, "").replace(/^\[ [!.] \] /, "").trim();
const plural = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;

export function ago(ms) {
  const m = Math.floor(ms / 60000);
  if (m < 1) return "<1m";
  if (m < 60) return `${m}m`;
  return m < 1440 ? `${Math.floor(m / 60)}h` : `${Math.floor(m / 1440)}d`;
}
const since = (at) => (at ? ago(Date.now() - at) : "");

export default class AgentsMap extends View {
  init(_props, cx) {
    this.work = {};
    this.asks = null;
    this.open = [];
    this.titles = new Map();
    this.steps = new Map();
    this.helpers = new Map();
    this.drawn = new Set();
    this.joined = new Set();
    this.size = null;
    this.zoom = null;
    this.picked = null;
    this.sending = new Map();
    this.shownAsk = null;
    this.draftAsk = null;
    this.scroll = ScrollHandle.new();
    this.input = InputState.new({ placeholder: "Or write your answer" });
    this.input.on("change", () => { this.draftAsk = this.input.value() ? this.draftAsk ?? this.shownAsk : null; });
    this.input.on("submit", (_e, cx) => {
      if (this.sending.has(this.picked)) return;
      const text = this.input.value(), id = this.draftAsk ?? this.shownAsk;
      this.draftAsk = this.shownAsk;
      if (text.trim() && id) cx.spawn((cx) => answer(this, text, id, cx));
    });
    if (checking()) return;
    cx.spawn((cx) => this.refresh(cx));
    cx.timer.every(15000, (cx) => cx.spawn((cx) => this.refresh(cx)));
    cx.spawn((cx) => this.refreshAsks(cx));
    cx.timer.every(15000, (cx) => cx.spawn((cx) => this.refreshAsks(cx)));
    cx.timer.every(5000, (cx) => { if (this.picked) cx.spawn((cx) => readSession(this, cx)); });
  }

  list() {
    const listed = new Map(agents().map((a) => [a.address, a]));
    const shownIn = new Map(panes().filter((p) => p.terminal).map((p) => [p.terminal, p]));
    return terminals().filter((x) => x.state === "live" && !x.address.includes("/") && (listed.has(x.address) || x.program?.agent)).map((x) => {
      const a = listed.get(x.address);
      const raw = a?.status ?? x.status;
      const title = clean(a?.title ?? x.title);
      const cwd = shownIn.get(x.address)?.cwd ?? x.cwd;
      return { address: x.address, name: x.name ?? null, cwd, requester: x.labels?.["mw.requester"] ?? null,
        pid: x.pid ?? null, inPane: shownIn.has(x.address), status: raw === "error" ? "blocked" : STATUS[raw] ? raw : "idle", since: a?.since ?? null, app: a?.app ?? x.app ?? x.program?.key ?? null,
        title: nameOf({ title, name: x.name, cwd, program: (a ?? x).program?.name, address: x.address }) };
    });
  }

  async refreshAsks(cx) {
    if (this.readingAsks) return;
    this.readingAsks = true;
    try {
      const next = await readAsks(exec, ASK_ORGS, this.asks);
      if (JSON.stringify(next) !== JSON.stringify(this.asks)) { this.asks = next; cx.notify(); }
    } finally { this.readingAsks = false; }
  }

  async refresh(cx) {
    if (this.reading) return;
    this.reading = true;
    try {
      const org = shared("spaces.org") ?? "all";
      const list = this.list().filter((a) => org === "all" || orgOfDir(a.cwd) === org);
      const before = JSON.stringify([this.work, [...this.titles], [...this.steps], [...this.helpers]]);
      const orgs = new Set(list.map((a) => projectOf(a.cwd)?.org).filter(Boolean));
      const work = {};
      for (const o of orgs) {
        const r = await exec("/bin/zsh", ["-c", '"$HOME/.local/bin/collie-ledger" ticket work --org "$1"', "work", o]).catch(() => null);
        try { work[o] = r?.code === 0 ? JSON.parse(r.stdout) : this.work[o] ?? []; } catch { work[o] = this.work[o] ?? []; }
      }
      this.work = work;
      if (this.teams) for (const o of orgs) {
        const r = await exec("/bin/zsh", ["-c", '"$HOME/.local/bin/collie-ledger" ticket list --org "$1"', "list", o]).catch(() => null);
        if (r?.code === 0) try { const found = JSON.parse(r.stdout); for (const x of found.tickets ?? found) if (x.title) this.titles.set(x.id, x.title); } catch {}
      }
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
      if (JSON.stringify([this.work, [...this.titles], [...this.steps], [...this.helpers]]) !== before || (shared("spaces.org") ?? "all") !== org) cx.notify();
    } finally { this.reading = false; }
  }

  pick(address, cx) {
    if (this.picked !== address) {
      this.picked = address;
      this.session = null;
      this.sent = null;
      this.input.set_value("");
      this.draftAsk = null;
      if (address) {
        cx.spawn((cx) => readSession(this, cx));
        cx.timer.after(80, () => this.scroll.scroll_to_item(0));
      }
    }
    cx.notify();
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
      .when(c.side === "left", (el) => el.border_l(LINE)).when(c.side === "right", (el) => el.border_r(LINE))
      .when(c.edge === "top", (el) => el.border_t(LINE)).when(c.edge === "bottom", (el) => el.border_b(LINE))
      .when(c.side === "left" && c.edge === "top", (el) => el.rounded_tl(c.r)).when(c.side === "right" && c.edge === "top", (el) => el.rounded_tr(c.r))
      .when(c.side === "left" && c.edge === "bottom", (el) => el.rounded_bl(c.r)).when(c.side === "right" && c.edge === "bottom", (el) => el.rounded_br(c.r))
      .opacity(on ? 1 : 0).when(!still, (el) => el.transition("opacity", { duration: 60, delay: c.delay })));
    const knot = div().id(`${id}-k`).absolute().left(line.tip[0] - 4).top(line.tip[1] - 4).size(8).rounded(4).bg(color)
      .opacity(on ? 1 : 0).when(!still, (el) => el.transition("opacity", { duration: 160, delay: line.end }));
    return { end: line.end, els: [...bars, ...corners, waits && still ? knot.loop("opacity", { from: 0.35, to: 1, period: 1600 }) : knot] };
  }

  icon(t, role, color, size) {
    return svg(ICON(ROLE_ICON[role])).size(size).flex_none().text_color(color);
  }

  press(el, address) {
    return el.cursor_pointer().on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click((_e, cx) => { cx.stop_propagation(); this.pick(address, cx); });
  }

  rows(t, e, s) {
    const px = (n) => n * s;
    const spine = solid(t.input, t.background);
    return v_flex().pt(px(BOX.rowsTop)).children(e.rows.map((r, i) => {
      const row = h_flex().id(`row-${e.agent.address}-${i}`).relative().h(px(BOX.row)).pl(px(20)).gap(px(8)).items_center().text_size(px(12.5)).text_color(r.kind === "sub" ? t.foreground : t.muted)
        .child(div().absolute().left(px(4)).top(0).w(1.5).h(i === e.rows.length - 1 ? px(BOX.row / 2) : px(BOX.row)).bg(spine))
        .child(div().absolute().left(px(4)).top(px(BOX.row / 2)).w(px(11)).h(1.5).bg(spine))
        .when(r.kind === "sub", (el) => el.child(this.icon(t, "subagent", dotOf(t, r.status), px(15))))
        .when(r.kind === "job", (el) => el.child(svg(ICON("terminal")).size(px(13)).flex_none().text_color(t.muted)))
        .child(div().flex_1().min_w(0).truncate().child(r.title))
        .when(Boolean(r.since), (el) => el.child(div().flex_none().text_size(px(12)).text_color(t.muted).child(since(r.since))));
      return r.kind === "sub" && r.address !== e.agent.address ? this.press(row.rounded(px(5)).hover((el) => el.bg(t.hover)), r.address) : row;
    }));
  }

  card(t, e, s, waiting, chip) {
    const a = e.agent, px = (n) => n * s;
    const amber = yellowOf(t);
    const wait = waiting.get(a.address), step = this.steps.get(a.address), on = this.picked === a.address;
    const line = wait ? wait.question : step?.name ?? `${STATUS[a.status]} ${since(a.since)}`.trim();
    return this.press(v_flex().id(`card-${a.address}`), a.address).h(px(cardHeight(e))).flex_none().px(px(12)).py(px(BOX.inner)).overflow_hidden()
      .rounded(px(9)).border(1).border_color(on ? t.accent : wait ? amber : t.border).bg(on ? t.selected : t.surface).hover((el) => el.bg(on ? t.selected : t.hover))
      .tooltip([a.title, line].join("\n"))
      .child(h_flex().h(px(BOX.place)).flex_none().gap(px(7)).items_center().text_size(px(12)).text_color(t.muted)
        .child(svg(ICON(e.worktree ? "worktree" : "folder")).size(px(13)).ml(px(3)).flex_none().text_color(t.muted))
        .child(div().flex_1().min_w(0).truncate().ml(px(3)).child(e.place))
        .when(Boolean(e.job.pr), (el) => el.child(h_flex().flex_none().gap(px(3)).items_center().child(svg(ICON("pr")).size(px(12)).text_color(t.muted)).child(`#${e.job.pr.number}`)))
        .when(chip && Boolean(e.job.ticket), (el) => el.child(this.chip(t, e.job.ticket, s))))
      .child(h_flex().h(px(BOX.name)).flex_none().gap(px(9)).items_center()
        .child(this.icon(t, e.role, wait ? amber : dotOf(t, a.status), px(19)))
        .child(div().flex_1().min_w(0).truncate().text_size(px(13.5)).font_medium().text_color(t.foreground).child(a.title)))
      .child(h_flex().h(px(BOX.line)).flex_none().gap(px(8)).pl(px(28)).items_center().text_size(px(12.5)).text_color(wait ? amber : t.muted)
        .child(div().flex_1().min_w(0).truncate().child(line))
        .when(!wait && Boolean(step), (el) => el.child(div().flex_none().child(`${step.at} of ${step.of}`))))
      .when(e.rows.length > 0, (el) => el.child(this.rows(t, e, s)));
  }

  chip(t, text, s) {
    return div().flex_none().max_w(110 * s).truncate().px(7 * s).rounded(5 * s).bg(t.raised).text_size(11.5 * s).text_color(t.foreground).child(text);
  }

  idle(t, e, s) {
    const a = e.agent, px = (n) => n * s, on = this.picked === a.address;
    const when = `${STATUS[a.status]} ${since(a.since)}`.trim();
    return this.press(h_flex().id(`idle-${a.address}`), a.address).h(px(BOX.idle)).flex_none().px(px(12)).gap(px(9)).items_center().rounded(px(7)).text_size(px(12.5)).text_color(t.muted)
      .when(on, (el) => el.bg(t.selected)).hover((el) => el.bg(on ? t.selected : t.hover)).tooltip([a.title, e.place].join("\n"))
      .child(this.icon(t, e.role, dotOf(t, a.status), px(16)))
      .child(div().flex_1().min_w(0).truncate().child(a.title))
      .child(div().flex_none().text_size(px(12)).child(e.worktree ? when : `${e.place} · ${when}`));
  }

  team(t, item, s, waiting) {
    const px = (n) => n * s;
    return v_flex().h(px(ticketHeight(item))).flex_none().p(px(BOX.inner)).rounded(px(10)).border(1).border_color(t.border).bg(t.background)
      .child(h_flex().h(px(BOX.ticket - 6)).mb(px(6)).flex_none().gap(px(8)).items_center().text_size(px(12.5)).child(this.chip(t, item.ticket, s))
        .child(div().flex_1().min_w(0).truncate().font_medium().text_color(t.foreground).child(this.titles.get(item.ticket) ?? ""))
        .child(div().flex_none().text_size(px(12)).text_color(t.muted).child(plural(item.cards.length + item.idle.length, "agent"))))
      .child(v_flex().gap(px(BOX.between)).children(item.cards.map((e) => this.card(t, e, s, waiting, false))))
      .children(item.idle.map((e) => this.idle(t, e, s)));
  }

  box(t, b, s, left, delay, waiting) {
    const px = (n) => n * s;
    const base = v_flex().id(b.id).absolute().left(px(b.x + PAD) + left).top(px(b.y + PAD)).w(px(b.w)).h(px(b.h)).rounded(px(12)).border(1).border_color(t.border).overflow_hidden()
      .opacity(this.drawn.has(b.id) ? 1 : 0).when(!this.joined.has(b.id), (el) => el.transition("opacity", { duration: 220, delay }));
    if (b.kind === "group") {
      const g = b.group;
      return base.bg(t.background).px(px(BOX.pad)).py(px(BOX.pad - 1))
        .child(h_flex().h(px(BOX.head)).flex_none().px(px(6)).pb(px(6)).gap(px(8)).items_center()
          .child(div().flex_1().min_w(0).truncate().text_size(px(13)).font_semibold().text_color(t.foreground).child(g.name))
          .when(g.worktrees > 0, (el) => el.child(div().flex_none().text_size(px(12)).text_color(t.muted).child(plural(g.worktrees, "worktree")))))
        .child(v_flex().flex_none().gap(px(BOX.between)).children(g.items.map((i) => (i.cards ? this.team(t, i, s, waiting) : this.card(t, i, s, waiting, true)))))
        .when(g.items.length > 0 && g.idle.length > 0, (el) => el.child(div().h(px(BOX.rule)).flex_none().pt(px(5)).child(div().h(1).bg(t.border))))
        .children(g.idle.map((e) => this.idle(t, e, s)));
    }
    const a = b.entry?.agent, wait = a && waiting.get(a.address), on = Boolean(a) && this.picked === a.address;
    const amber = yellowOf(t);
    const waits = b.waits ? `${b.waits} ${b.waits === 1 ? "waits" : "wait"} on you` : null;
    const line = wait ? wait.question : [b.projects > 0 && plural(b.projects, "project"), waits, a && !b.projects && `${STATUS[a.status]} ${since(a.since)}`.trim(), !a && b.org !== "other" && "no lead running"].filter(Boolean).join(" · ");
    const el = base.pt(px(13)).gap(px(4)).px(px(14)).bg(on ? t.selected : t.surface).border_color(on ? t.accent : wait ? amber : t.border)
      .child(h_flex().gap(px(9)).items_center().when(Boolean(a), (x) => x.child(this.icon(t, b.entry.role, wait ? amber : dotOf(t, a.status), px(21))))
        .child(div().flex_1().min_w(0).truncate().text_size(px(14)).font_medium().text_color(a ? t.foreground : t.muted).child(a ? a.title : ORG[b.org] ?? b.org)))
      .child(div().truncate().pl(a ? px(30) : 0).text_size(px(12.5)).text_color(wait ? amber : t.muted).child(line || " "))
      .when(Boolean(b.entry?.rows.length), (x) => x.child(this.rows(t, b.entry, s)));
    return a ? this.press(el.hover((x) => x.bg(on ? t.selected : t.hover)), a.address) : el;
  }

  moveBar(t, order, needs, unread) {
    const waits = order.filter((id) => needs.has(id));
    const at = order.indexOf(this.picked);
    const go = (id, label, tip, to) => div().id(id).px(7).h(22).rounded(5).flex().items_center().text_color(t.muted).cursor_pointer().tooltip(tip)
      .hover((el) => el.bg(t.hover).text_color(t.foreground)).on_click((_e, cx) => { const next = to(); if (next) this.pick(next, cx); }).child(label);
    const bar = () => h_flex().p(3).gap(2).items_center().rounded(8).border(1).border_color(t.border).bg(t.surface).text_size(12);
    return h_flex().absolute().left(14).bottom(14).gap(8).items_center()
      .child(bar().child(go("move-back", "‹", "Previous agent", () => stepTo(order, this.picked, -1)))
        .child(div().px(4).text_color(t.muted).child(at < 0 ? plural(order.length, "agent") : `${at + 1} of ${order.length}`))
        .child(go("move-on", "›", "Next agent", () => stepTo(order, this.picked, 1))))
      .when(waits.length > 0, (el) => el.child(bar().border_color(yellowOf(t))
        .child(go("move-waiting", `${waits.length} ${waits.length === 1 ? "waits" : "wait"} on you`, "Show the next one that waits on you", () => stepTo(waits, this.picked, 1)).text_color(yellowOf(t)).font_medium())))
      .when(Boolean(unread), (el) => el.child(bar().id("asks-unread").child(div().px(7).text_color(t.muted).child(unread))));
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
    const root = div().id("agents-map").relative().size_full().bg(t.background).on_size_change((size, cx) => {
      const z = settings().zoom ?? 1;
      this.size = { width: size.width / z, height: size.height / z };
      cx.notify();
    });
    if (!this.size) return root;
    const org = shared("spaces.org") ?? "all";
    const list = this.list();
    this.open = seated(asksIn(this.asks?.items ?? [], org), list);
    const unread = unreadText(this.asks, org, ORG);
    const waiting = needsOf(waitingOf(this.open, list), list);
    const b = board(list, terminals(), { org, helpers: this.helpers, waiting, work: this.work });
    const all = entries(b), order = orderOf(b);
    if (!all.length) return root.child(div().size_full().flex().items_center().justify_center().text_size(13).text_color(t.dim).child("No agents running. They show up here when they start."))
      .when(Boolean(unread), (el) => el.child(div().absolute().left(14).bottom(14).text_size(12).text_color(t.muted).child(unread)));
    this.teams = b.orgs.some((o) => o.groups.some((g) => g.items.some((i) => i.cards)));
    const chosen = all.find((e) => e.agent.address === this.picked) ?? this.tucked(all, list);
    const place = chosen ? cardPlace(this.size) : null;
    const room = place?.room ?? this.size;
    const inner = { width: room.width - PAD * 2, height: room.height - PAD * 2 };
    const drawing = layout(b, inner.width / 0.8);
    const s = this.zoom ?? fit({ w: drawing.w, h: Math.min(drawing.h, inner.height / 0.8) }, inner);
    const kids = Map.groupBy(drawing.threads, (th) => th.from);
    const ready = new Map(), threads = [];
    const amber = yellowOf(t), quiet = solid(t.input, t.background);
    const w = (drawing.w + PAD * 2) * s, h = (drawing.h + PAD * 2) * s;
    const left = Math.max(0, Math.floor((room.width - w) / 2));
    const spot = (chosen && spotOf(drawing, this.picked)) ?? { x: 0, y: 0, w: 0, h: 0 };
    const grow = (id, delay) => {
      ready.set(id, delay);
      for (const th of kids.get(id) ?? []) {
        const drawnThread = this.thread(t, th, s, this.joined.has(id) ? 0 : delay + 120, th.waits ? amber : quiet, th.waits);
        threads.push({ waits: th.waits, els: drawnThread.els });
        grow(th.to, drawnThread.end);
      }
    };
    const fed = new Set(drawing.threads.map((th) => th.to));
    for (const x of drawing.boxes) if (!fed.has(x.id)) grow(x.id, 0);
    if (this.readOrg && this.readOrg !== org && !this.reading && !this.catching) {
      this.catching = true;
      cx.timer.after(0, (cx) => { this.catching = false; cx.spawn((cx) => this.refresh(cx)); });
    }
    this.reveal(drawing.boxes.map((x) => x.id), cx);
    threads.sort((x, y) => x.waits - y.waits);
    for (const x of drawing.boxes) if (x.kind === "lead") {
      const under = x.org === "workspace" ? all : [b.orgs.find((o) => o.org === x.org)].flatMap((o) => entries({ bossEntry: null, orgs: [o] }));
      x.waits = under.filter((e) => waiting.has(e.agent.address)).length;
    }
    const map = div().absolute().left(0).top(0).w(room.width).h(room.height)
      .child(div().id("map-scroll").size_full().overflow_scroll().track_scroll(this.scroll)
        .child(div().absolute().left(spot.x * s + left).top(spot.y * s).w((spot.w + PAD * 2) * s).h((spot.h + PAD * 2) * s + 30))
        .child(div().relative().w(Math.max(w, room.width)).h(Math.max(h + 44, room.height))
          .child(div().absolute().left(left).top(0).w(w).h(h).children(threads.flatMap((x) => x.els)))
          .children(drawing.boxes.map((x) => this.box(t, x, s, left, ready.get(x.id) ?? 0, waiting)))))
      .child(this.moveBar(t, order, waiting, unread))
      .child(this.zoomBar(t, s));
    this.target = chosen ? { address: chosen.agent.address, cwd: chosen.agent.cwd } : null;
    return root.child(map).when(Boolean(chosen), (el) => el.child(renderCard(this, t, { amber, entry: chosen, place, wait: waiting.get(chosen.agent.address), color: waiting.has(chosen.agent.address) ? amber : dotOf(t, chosen.agent.status), status: STATUS[chosen.agent.status], since })));
  }

  tucked(all, list) {
    const agent = this.picked && list.find((a) => a.address === this.picked);
    const owner = agent && all.find((e) => e.subs.some((x) => x.address === this.picked));
    return owner ? { ...owner, agent, role: "subagent", startedBy: owner.agent.title, subs: [], jobs: [], rows: [] } : null;
  }
}
