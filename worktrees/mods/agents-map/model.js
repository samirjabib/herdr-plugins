export const BOX = { w: 340, lead: 72, gap: 24, rise: 48, stack: 16, indent: 26, pad: 10, head: 36, between: 8, place: 22, name: 24, line: 20, inner: 10, row: 25, rowsTop: 7, ticket: 28, idle: 30, rule: 9 };
const THREAD = { corner: 9, line: 2 };

export function orgOfDir(dir) {
  return /\/mac-workspace\/(ag|cs|personal)\//.exec(`${dir ?? ""}/`)?.[1] ?? "other";
}

export function worktreeOf(dir) {
  return /\/worktrees\/([^/]+)/.exec(dir ?? "")?.[1] ?? null;
}

export function projectOf(dir) {
  const m = /^(.*\/mac-workspace\/(ag|cs|personal)\/([^/]+))\/(?:main|worktrees)(?:\/|$)/.exec(dir ?? "");
  return m ? { org: m[2], name: m[3], base: m[1] } : null;
}

export function orgRootOf(dir) {
  const m = /\/mac-workspace(?:\/(cs|ag|personal))?\/?$/.exec(dir ?? "");
  return m ? m[1] ?? "workspace" : null;
}

export function orchOf(name) {
  return /^orch-(workspace|cs|ag|personal)$/.exec(name ?? "")?.[1] ?? null;
}

const IN_TERMINAL = "Answer it in its terminal";
const telling = (s) => /\s|[?？]/.test(s);

export function waitingOf(items, agents) {
  const status = new Map((Array.isArray(agents) ? agents : []).map((a) => [a.address, a.status]));
  const out = new Map();
  for (const it of Array.isArray(items) ? items : []) {
    if (!["needs-ok", "blocked"].includes(it?.type) || !status.has(it.terminal) || status.get(it.terminal) === "working") continue;
    if ((out.get(it.terminal)?.ts ?? -1) >= it.ts) continue;
    const question = (it.card?.question || String(it.text ?? "").split("\n")[0] || it.title || "").trim();
    out.set(it.terminal, { ts: it.ts, question: telling(question) ? question : IN_TERMINAL });
  }
  return out;
}

export function parentsOf(list, terminals) {
  const shown = new Map(list.map((a) => [a.address, a]));
  const byName = new Map(list.filter((a) => a.name).map((a) => [a.name, a.address]));
  const startedBy = new Map(terminals.map((x) => [x.address, x.parent ?? null]));
  const boss = list.find((a) => orchOf(a.name) === "workspace")?.address ?? null;
  const out = new Map();
  const loops = (from, to) => {
    for (let x = to; x; x = out.get(x)) if (x === from) return true;
    return false;
  };
  for (const a of list) {
    const seat = orchOf(a.name);
    if (seat) { out.set(a.address, seat === "workspace" ? null : boss); continue; }
    let up = startedBy.get(a.address) ?? null;
    const seen = new Set([a.address]);
    while (up && !shown.has(up) && !seen.has(up)) { seen.add(up); up = startedBy.get(up) ?? null; }
    const lead = byName.get(`orch-${orgOfDir(a.cwd)}`) ?? null;
    const ok = (x) => x && shown.has(x) && !loops(a.address, x);
    out.set(a.address, [up, byName.get(a.requester), lead, boss].find(ok) ?? null);
  }
  return out;
}

export function workOf(cwd, work) {
  const p = projectOf(cwd);
  if (!p) return { org: orgOfDir(cwd), project: null, ticket: null, pr: null };
  const place = worktreeOf(cwd);
  let best = null;
  for (const ticket of place ? work?.[p.org] ?? [] : []) {
    const link = (ticket.worktrees ?? []).find((w) => w.project === p.name && w.worktree === place);
    if (!link) continue;
    const score = [ticket.state === "done" ? 0 : 1, link.last_at ?? 0];
    if (!best || score[0] > best.score[0] || (score[0] === best.score[0] && score[1] > best.score[1])) best = { ticket, score };
  }
  const url = best?.ticket.prs?.at(-1) ?? null;
  const number = Number(/\/pull\/(\d+)/.exec(url ?? "")?.[1]);
  return { org: p.org, project: p.name, ticket: best?.ticket.id ?? null, pr: number ? { number, url } : null };
}

const NOTE = /^[\s·:.,–—-]*\(([^)]*)\)[\s·:.,–—-]*/;

function stepName(text) {
  let name = text, note = null;
  for (let m = NOTE.exec(name); m; m = NOTE.exec(name)) { note ??= m[1]; name = name.slice(m[0].length); }
  const first = name.split(" · ")[0].replace(/[`*]/g, "").trim();
  return note && (!first || /^S\d+(?:\s*[,-]\s*S\d+)*$/.test(first)) ? note.trim() : first;
}

export function stepOf(doc) {
  const body = String(doc ?? "").split(/^## Tasks\s*$/m)[1]?.split(/^## /m)[0] ?? "";
  const tasks = [...body.matchAll(/^- \[([ xX])\] (?:T\d+\w*[:.]?\s+)?(.+)$/gm)].map((m) => ({ done: m[1] !== " ", text: m[2] }));
  const open = tasks.filter((x) => !x.done);
  const now = open.find((x) => /·\s*running\b/.test(x.text)) ?? open[0];
  if (!now) return null;
  return { name: stepName(now.text), at: tasks.indexOf(now) + 1, of: tasks.length };
}

const LEAD = { workspace: "Boss", cs: "CS lead", ag: "AG lead", personal: "Personal lead" };
const SHELL = /^-?(?:zsh|bash|sh|fish|dash|login)$/;
const spoken = (slug) => { const words = slug.replace(/[-_]+/g, " ").trim(); return words.charAt(0).toUpperCase() + words.slice(1); };

export function roleOf(a) {
  if (orchOf(a?.name) === "workspace") return "boss";
  return /^orch-/.test(a?.name ?? "") ? "lead" : "agent";
}

export function nameOf({ title, name, cwd, program, address }) {
  const seat = orchOf(name);
  if (seat) return LEAD[seat];
  const says = (s) => Boolean(s) && !SHELL.test(s) && s !== address;
  if (says(title) && title !== program && !/^[~/]/.test(title)) return title;
  if (/^orch-/.test(name ?? "")) return "Project lead";
  const slug = [name, worktreeOf(cwd)].find(says);
  return slug ? spoken(slug) : says(program) ? program : "Agent";
}

function rowsOf(subs, jobs) {
  const few = (list, most, kind, more) => list.length <= most ? list.map((x) => ({ kind, ...x })) : [...list.slice(0, most - 1).map((x) => ({ kind, ...x })), { kind: "more", title: `${list.length - most + 1} ${more}` }];
  return [...few(subs, 3, "sub", "more subagents"), ...few(jobs, 2, "job", "more in the background")];
}

export function board(list, terminals, { org = "all", helpers = new Map(), waiting = new Map(), work = {} } = {}) {
  const orgOf = (a) => orchOf(a.name) ?? (orgRootOf(a.cwd) || orgOfDir(a.cwd));
  const shown = org === "all" ? list : list.filter((a) => orgOf(a) === org);
  const parents = parentsOf(shown, terminals);
  const byAddress = new Map(shown.map((a) => [a.address, a]));
  const starts = new Set(parents.values());
  const inside = (a) => a.inPane === false && Boolean(a.cwd) && !orchOf(a.name) && a.status !== "blocked" && !starts.has(a.address) && !helpers.get(a.address)?.length && !waiting.has(a.address) && byAddress.get(parents.get(a.address))?.cwd === a.cwd;
  const agents = new Set(list.map((a) => a.address));
  const entry = (a) => {
    const subs = [...shown.filter((x) => inside(x) && parents.get(x.address) === a.address).map((x) => ({ title: x.title, address: x.address, status: x.status, since: x.since ?? null })),
      ...(helpers.get(a.address) ?? []).map((h) => ({ title: h.title, address: a.address, status: "working", since: h.since ?? null }))];
    const jobs = terminals.filter((x) => x.parent === a.address && x.state === "live" && !agents.has(x.address) && !x.program?.agent)
      .map((x) => ({ title: x.name || x.argv?.[0]?.split("/").at(-1) || x.address, address: x.address, since: x.created_ms ?? null }));
    const up = byAddress.get(parents.get(a.address));
    const worktree = Boolean(projectOf(a.cwd) && worktreeOf(a.cwd));
    return { agent: a, role: roleOf(a), startedBy: up?.title ?? null, job: workOf(a.cwd, work), worktree, place: worktree ? worktreeOf(a.cwd) : projectOf(a.cwd) ? "main" : a.cwd?.split("/").at(-1) || "home", subs, jobs, rows: rowsOf(subs, jobs) };
  };
  const orgs = new Map();
  const seat = (name) => {
    const key = name === "workspace" ? "other" : name;
    if (!orgs.has(key)) orgs.set(key, { org: key, lead: null, entry: null, groups: new Map() });
    return orgs.get(key);
  };
  let boss = null;
  for (const a of shown) {
    const role = orchOf(a.name);
    if (role === "workspace" && !boss) { boss = entry(a); continue; }
    if (role && role !== "workspace" && !seat(role).lead) { const o = seat(role); o.lead = a; o.entry = entry(a); continue; }
    if (inside(a)) continue;
    const o = seat(orgOf(a));
    const name = projectOf(a.cwd)?.name ?? "No project";
    if (!o.groups.has(name)) o.groups.set(name, { id: `box-${o.org}-${name}`, name, all: [] });
    o.groups.get(name).all.push(entry(a));
  }
  const big = (e) => e.agent.status === "working" || e.agent.status === "blocked" || waiting.has(e.agent.address) || Boolean(helpers.get(e.agent.address)?.length) || e.subs.some((x) => x.status === "working");
  const group = ({ id, name, all }) => {
    const mates = Map.groupBy(all.filter((e) => e.job.ticket), (e) => e.job.ticket);
    const items = [], idle = [], seen = new Set();
    for (const e of all) {
      const ticket = e.job.ticket;
      const team = mates.get(ticket) ?? [];
      if (team.length < 2 || !team.some(big)) { (big(e) ? items : idle).push(e); continue; }
      if (seen.has(ticket)) continue;
      seen.add(ticket);
      items.push({ ticket, cards: team.filter(big), idle: team.filter((x) => !big(x)) });
    }
    const places = new Set(all.filter((e) => e.worktree).map((e) => e.place));
    return { id, name, worktrees: places.size, items, idle, waits: all.some((e) => waiting.has(e.agent.address)) };
  };
  return { boss: boss?.agent ?? null, bossEntry: boss, orgs: [...orgs.values()].map((o) => ({ ...o, leadWaits: Boolean(o.lead) && waiting.has(o.lead.address), groups: [...o.groups.values()].map(group) })) };
}

const entriesOf = (group) => [...group.items.flatMap((i) => (i.cards ? [...i.cards, ...i.idle] : [i])), ...group.idle];

export function entries(b) {
  return [b.bossEntry, ...b.orgs.flatMap((o) => [o.entry, ...o.groups.flatMap(entriesOf)])].filter(Boolean);
}

export const orderOf = (b) => entries(b).map((e) => e.agent.address);

const rowsHeight = (e) => (e?.rows.length ? BOX.rowsTop + e.rows.length * BOX.row : 0);
export const cardHeight = (e) => BOX.inner * 2 + BOX.place + BOX.name + BOX.line + rowsHeight(e);
const leadHeight = (e) => BOX.lead + rowsHeight(e);
const pile = (sizes) => sizes.reduce((n, h) => n + h, 0) + BOX.between * Math.max(0, sizes.length - 1);
export const ticketHeight = (i) => BOX.inner * 2 + BOX.ticket + pile(i.cards.map(cardHeight)) + i.idle.length * BOX.idle;
export const groupHeight = (g) => BOX.pad * 2 + BOX.head + pile(g.items.map((i) => (i.cards ? ticketHeight(i) : cardHeight(i)))) + (g.idle.length ? (g.items.length ? BOX.rule : 0) + g.idle.length * BOX.idle : 0);

function columnsOf(groups, count) {
  const columns = Array.from({ length: Math.min(count, groups.length) }, () => ({ groups: [], h: 0 }));
  for (const g of groups) {
    const low = columns.reduce((a, c) => (c.h < a.h ? c : a));
    low.groups.push(g);
    low.h += groupHeight(g) + BOX.stack;
  }
  return columns.map((c) => ({ groups: c.groups, w: BOX.w + (c.groups.length > 1 ? BOX.indent : 0) }));
}

const widthOf = (columns) => Math.max(BOX.w, columns.reduce((n, c) => n + c.w, 0) + BOX.gap * Math.max(0, columns.length - 1));

export function layout(b, width) {
  const plans = b.orgs.map((o) => ({ o, count: Math.max(1, o.groups.length), columns: columnsOf(o.groups, o.groups.length) }));
  const total = () => plans.reduce((n, p) => n + widthOf(p.columns), 0) + BOX.gap * 2 * Math.max(0, plans.length - 1);
  while (total() > width) {
    const most = plans.reduce((a, p) => (p.count > a.count ? p : a), { count: 1 });
    if (most.count < 2) break;
    most.count -= 1;
    most.columns = columnsOf(most.o.groups, most.count);
  }
  const boxes = [], threads = [];
  const bossH = leadHeight(b.bossEntry), top = b.boss ? bossH + BOX.rise : 0;
  const centers = [];
  let x = 0;
  for (const { o, columns } of plans) {
    const w = widthOf(columns);
    const tall = leadHeight(o.entry), y = top + tall + BOX.rise, mid = y - BOX.rise / 2;
    const id = `lead-${o.org}`;
    const tails = [], own = [];
    let cx = x + (w - (columns.reduce((n, c) => n + c.w, 0) + BOX.gap * Math.max(0, columns.length - 1))) / 2;
    for (const c of columns) {
      const left = cx + c.w - BOX.w, center = left + BOX.w / 2;
      let gy = y;
      for (const g of c.groups) {
        const h = groupHeight(g);
        boxes.push({ id: g.id, kind: "group", group: g, x: left, y: gy, w: BOX.w, h });
        const spine = cx + BOX.indent / 2, knot = gy + BOX.head / 2 + BOX.pad / 2;
        tails.push({ to: g.id, waits: g.waits, tail: c.groups.length > 1 ? [[spine, mid], [spine, knot], [left, knot]] : [[center, mid], [center, gy]] });
        gy += h + BOX.stack;
      }
      own.push(center);
      cx += c.w + BOX.gap;
    }
    const center = own.length ? (own[0] + own.at(-1)) / 2 : x + w / 2;
    boxes.push({ id, kind: "lead", org: o.org, entry: o.entry, projects: o.groups.filter((g) => g.name !== "No project").length, x: center - BOX.w / 2, y: top, w: BOX.w, h: tall });
    for (const t of tails) threads.push({ from: id, to: t.to, waits: t.waits, points: [[center, top + tall], [center, mid], ...t.tail] });
    centers.push({ id, center, waits: o.leadWaits || o.groups.some((g) => g.waits) });
    x += w + BOX.gap * 2;
  }
  if (b.boss) {
    const center = centers.length ? (centers[0].center + centers.at(-1).center) / 2 : BOX.w / 2;
    boxes.push({ id: "lead-boss", kind: "lead", org: "workspace", entry: b.bossEntry, projects: 0, x: center - BOX.w / 2, y: 0, w: BOX.w, h: bossH });
    for (const c of centers) threads.push({ from: "lead-boss", to: c.id, waits: c.waits, points: [[center, bossH], [center, bossH + BOX.rise / 2], [c.center, bossH + BOX.rise / 2], [c.center, top]] });
  }
  return { boxes, threads, w: Math.max(0, ...boxes.map((k) => k.x + k.w)), h: Math.max(0, ...boxes.map((k) => k.y + k.h)) };
}

export function spotOf({ boxes }, address) {
  const here = (e) => e?.agent.address === address || e?.subs.some((x) => x.address === address);
  for (const b of boxes) {
    const at = (y, h) => ({ x: b.x, y: b.y + y, w: b.w, h });
    if (b.kind === "lead") { if (here(b.entry)) return at(0, b.h); continue; }
    let y = BOX.pad + BOX.head;
    for (const i of b.group.items) {
      if (!i.cards) { if (here(i)) return at(y, cardHeight(i)); y += cardHeight(i) + BOX.between; continue; }
      let iy = y + BOX.inner + BOX.ticket;
      for (const [n, e] of i.cards.entries()) { if (here(e)) return at(iy, cardHeight(e)); iy += cardHeight(e) + (n < i.cards.length - 1 ? BOX.between : 0); }
      for (const e of i.idle) { if (here(e)) return at(iy, BOX.idle); iy += BOX.idle; }
      y += ticketHeight(i) + BOX.between;
    }
    y += b.group.items.length ? BOX.rule - BOX.between : 0;
    for (const e of b.group.idle) { if (here(e)) return at(y, BOX.idle); y += BOX.idle; }
  }
  return null;
}

const asks = (items, address) => (Array.isArray(items) ? items : []).filter((i) => ["needs-ok", "blocked"].includes(i?.type) && i.terminal === address);
const guarded = (i) => Boolean(i.merge || i.handoff || i.choices?.some((c) => /^(?:granted|declined)$/.test(c)));

export function askOf(items, address) {
  const open = asks(items, address);
  const last = open.reduce((a, i) => (!a || i.ts > a.ts ? i : a), null);
  if (!last) return null;
  const card = last.card;
  const options = (card?.options ?? []).filter((o) => o?.label).map((o) => ({ label: o.label, effect: o.effect || null, recommended: o.label === card.recommendation }));
  return { id: last.id, question: (card?.question || String(last.text ?? "").split("\n")[0] || last.title || "").trim(), since: last.ts, here: !open.some(guarded), options };
}

export const answerText = (text, id) => `Answer to ask ${id}: ${text.replace(/\s+/g, " ").trim()}`;

const UNREAD = "The open questions could not be checked, so nothing was sent";

export function stopOf(items, address, id, answered) {
  if (answered[id]) return "You already answered this question";
  if (!Array.isArray(items)) return UNREAD;
  const open = askOf(items, address);
  if (!open) return "This question is no longer open, so nothing was sent";
  if (open.id !== id) return "The question changed, so nothing was sent. Read it again";
  return open.here ? null : "Answer this one in its terminal";
}

export function skillStop(items, address) {
  if (!Array.isArray(items)) return UNREAD;
  return askOf(items, address)?.here === false ? "An approval is open: answer it in its terminal first" : null;
}

export const remember = (answered, id, text) => Object.fromEntries([...Object.entries(answered), [id, text]].slice(-50));

const SIDE = { w: 330, gap: 14, least: 760 };

export function cardPlace({ width, height }) {
  if (width >= SIDE.least) return { side: "right", size: SIDE.w, room: { width: width - SIDE.w - SIDE.gap * 2, height } };
  const size = Math.max(300, Math.round(height * 0.5));
  return { side: "bottom", size, room: { width, height: Math.max(0, height - size - SIDE.gap * 2) } };
}

const MIN_FIT = 0.6;

export function fit(size, pane) {
  const s = Math.min(1, pane.width / size.w, pane.height / size.h);
  return Math.max(MIN_FIT, Math.floor(s * 100) / 100);
}

export function strokes(points, { scale = 1, delay = 0 } = {}) {
  const path = points.map(([x, y]) => [x * scale, y * scale]).filter((p, i, all) => {
    const a = all[i - 1], b = all[i + 1];
    if (a && a[0] === p[0] && a[1] === p[1]) return false;
    return !(a && b && ((a[0] === p[0] && p[0] === b[0]) || (a[1] === p[1] && p[1] === b[1])));
  });
  const L = THREAD.line, bars = [], corners = [];
  const len = (i) => Math.abs(path[i + 1][0] - path[i][0]) + Math.abs(path[i + 1][1] - path[i][1]);
  const radius = path.slice(1, -1).map((_, i) => Math.min(THREAD.corner * scale, len(i) / 2, len(i + 1) / 2));
  let at = delay;
  for (let i = 0; i + 1 < path.length; i += 1) {
    const [x1, y1] = path[i], [x2, y2] = path[i + 1];
    const upright = x1 === x2;
    const r0 = i ? radius[i - 1] : 0, r1 = i + 2 < path.length ? radius[i] : 0;
    const size = Math.max(0, len(i) - r0 - r1);
    const grow = upright ? (y2 > y1 ? "down" : "up") : x2 > x1 ? "right" : "left";
    const ms = Math.round(Math.min(260, 90 + size * 0.5));
    const start = upright ? (grow === "down" ? y1 + r0 : y2 + r1) : grow === "right" ? x1 + r0 : x2 + r1;
    bars.push({ grow, ms, delay: at, x: upright ? x1 - L / 2 : start, y: upright ? start : y1 - L / 2, w: upright ? L : size, h: upright ? size : L });
    at += ms;
    if (r1 > 0) {
      const [x3, y3] = path[i + 2];
      const sx = upright ? Math.sign(x3 - x1) : Math.sign(x1 - x2), sy = upright ? Math.sign(y1 - y2) : Math.sign(y3 - y1);
      corners.push({ delay: at, r: r1, x: sx > 0 ? x2 - L / 2 : x2 - r1 - L / 2, y: sy > 0 ? y2 - L / 2 : y2 - r1 - L / 2, size: r1 + L, side: sx > 0 ? "left" : "right", edge: sy > 0 ? "top" : "bottom" });
    }
  }
  return { bars, corners, end: at, tip: path.at(-1) };
}

export function solid(color, under) {
  const c = /^#([0-9a-f]{6})([0-9a-f]{2})$/i.exec(color ?? ""), u = /^#([0-9a-f]{6})/i.exec(under ?? "");
  if (!c || !u) return color;
  const a = parseInt(c[2], 16) / 255;
  const at = (hex, i) => parseInt(hex.slice(i, i + 2), 16);
  return `#${[0, 2, 4].map((i) => Math.round(at(c[1], i) * a + at(u[1], i) * (1 - a)).toString(16).padStart(2, "0")).join("")}`;
}

export function needsOf(waiting, list) {
  const needs = new Map(waiting);
  for (const a of list) if (a.status === "blocked" && !needs.has(a.address)) needs.set(a.address, { question: IN_TERMINAL });
  return needs;
}

export function stepTo(ids, current, by) {
  if (!ids.length) return null;
  const at = ids.indexOf(current);
  if (at < 0) return by > 0 ? ids[0] : ids.at(-1);
  return ids[(at + by + ids.length) % ids.length];
}

const plain = (s) => s.replace(/\*\*|`/g, "").trim();
const section = (doc, name) => doc.split(new RegExp(`^## ${name}\\s*$`, "m"))[1]?.split(/^## /m)[0] ?? "";

export function oddOf(doc) {
  const text = String(doc ?? "");
  const specs = [...section(text, "Specs").matchAll(/^- (S\d+\w*)[:.]?\s+(.+)$/gm)].map((m) => ({ id: m[1], text: plain(m[2]) }));
  const tasks = [...section(text, "Tasks").matchAll(/^- \[([ xX])\] (?:(T\d+\w*)[:.]?\s+)?(.+)$/gm)].map((m) => ({
    id: m[2] ?? "", text: plain(m[3].split(" · ")[0]), state: m[1] !== " " ? "done" : /·\s*running\b/.test(m[3]) ? "running" : "open" }));
  if (!specs.length && !tasks.length) return null;
  return { title: plain(/^# (.+)$/m.exec(text)?.[1] ?? ""), specs, tasks, done: tasks.filter((x) => x.state === "done").length };
}

export function changesOf(porcelain, shortstat) {
  const files = String(porcelain ?? "").split("\n").filter(Boolean).length;
  if (!files) return "Nothing uncommitted";
  const add = /(\d+) insertion/.exec(shortstat ?? "")?.[1], cut = /(\d+) deletion/.exec(shortstat ?? "")?.[1];
  const lines = [add && `+${add}`, cut && `−${cut}`].filter(Boolean).join(" ");
  return `${files} ${files === 1 ? "file" : "files"}${lines ? `, ${lines}` : ""}`;
}
