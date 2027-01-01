export const CARD = { w: 230, h: 128, lead: 72, mini: 36, miniGap: 8, gap: 22, rise: 64, stackGap: 14, indent: 24, corner: 9, line: 2 };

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

const MOST_HELPERS = 4;

function helperNodes(owner, found) {
  const cut = found.length > MOST_HELPERS ? MOST_HELPERS - 1 : found.length;
  const shown = found.slice(0, cut);
  if (found.length > cut) shown.push({ title: `${found.length - cut} more helpers` });
  return shown.map((h, i) => ({ id: `help-${owner}-${i}`, helper: { title: h.title, address: h.address ?? owner, status: h.status ?? "working" }, kids: [] }));
}

export function forest(list, terminals, org = "all", helpers = new Map(), waiting = new Map()) {
  const orgOf = (a) => orchOf(a.name) ?? (orgRootOf(a.cwd) || orgOfDir(a.cwd));
  const shown = org === "all" ? list : list.filter((a) => orgOf(a) === org);
  const parents = parentsOf(shown, terminals);
  const nodes = new Map(shown.map((a) => [a.address, { id: a.address, agent: a, short: Boolean(orchOf(a.name)) && !waiting.has(a.address), kids: [] }]));
  const roots = [];
  const seats = new Map();
  const byAddress = new Map(shown.map((a) => [a.address, a]));
  const starts = new Set(parents.values());
  const small = (a) => a.inPane === false && a.status !== "blocked" && !starts.has(a.address) && !helpers.get(a.address)?.length && !waiting.has(a.address) && byAddress.get(parents.get(a.address))?.cwd === a.cwd;
  const found = new Map(shown.map((a) => [a.address, []]));
  for (const a of shown.filter(small)) found.get(parents.get(a.address)).push({ title: a.title, address: a.address, status: a.status });
  for (const a of shown) found.get(a.address).push(...(helpers.get(a.address) ?? []));
  for (const a of shown) {
    if (small(a)) continue;
    const node = nodes.get(a.address);
    const up = nodes.get(parents.get(a.address));
    if (up) { up.kids.push(node); continue; }
    const seat = orgOf(a);
    if (orchOf(a.name)) { roots.push(node); continue; }
    if (!seats.has(seat)) {
      seats.set(seat, { id: `seat-${seat}`, seat, short: true, kids: [] });
      roots.push(seats.get(seat));
    }
    seats.get(seat).kids.push(node);
  }
  for (const a of shown) nodes.get(a.address).kids.push(...helperNodes(a.address, found.get(a.address)));
  return roots;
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

const onlyHelpers = (node) => node.kids.every((k) => k.helper);
const tuckedHeight = (node) => node.kids.length * (CARD.mini + CARD.miniGap);

function tuck(node, card, out) {
  const spine = card.x + CARD.indent / 2;
  node.kids.forEach((k, i) => {
    const mini = { id: k.id, x: card.x + CARD.indent, y: card.y + card.h + CARD.miniGap + i * (CARD.mini + CARD.miniGap), w: card.w - CARD.indent, h: CARD.mini };
    const at = mini.y + mini.h / 2;
    out.cards.push(mini);
    out.threads.push({ from: node.id, to: k.id, points: [[spine, card.y + card.h], [spine, at], [mini.x, at]] });
  });
}

function measure(node, stack) {
  if (onlyHelpers(node)) return { node, groups: [], kidsW: 0, w: CARD.w };
  const small = node.kids.filter((k) => k.helper);
  const cards = node.kids.filter((k) => !k.helper);
  const leaves = cards.filter(onlyHelpers);
  const stacked = stack > 1 && leaves.length > 1;
  const groups = [];
  if (!stacked) for (const k of cards) groups.push({ kids: [k] });
  else {
    for (const k of cards) if (!onlyHelpers(k)) groups.push({ kids: [k] });
    for (let i = 0; i < leaves.length; i += stack) groups.push({ kids: leaves.slice(i, i + stack) });
  }
  if (small.length) groups.push({ kids: small, column: true });
  for (const g of groups) {
    g.column ||= g.kids.length > 1;
    g.box = g.column ? null : measure(g.kids[0], stack);
    g.w = g.column ? CARD.w + CARD.indent : g.box.w;
  }
  const kidsW = groups.reduce((n, g) => n + g.w, 0) + CARD.gap * Math.max(0, groups.length - 1);
  return { node, groups, kidsW, w: Math.max(CARD.w, kidsW) };
}

function place(box, x, y, out) {
  const { node, groups, kidsW, w } = box;
  const tall = node.short ? CARD.lead : CARD.h;
  const top = y + tall + CARD.rise;
  const mid = y + tall + CARD.rise / 2;
  const centers = [];
  let gx = x + (w - kidsW) / 2;
  const threads = [];
  for (const g of groups) {
    if (g.column) {
      const spine = gx + CARD.indent / 2;
      let ky = top;
      for (const k of g.kids) {
        const card = { id: k.id, x: gx + CARD.indent, y: ky, w: CARD.w, h: k.helper ? CARD.mini : CARD.h };
        ky += card.h + (k.helper ? CARD.miniGap : CARD.stackGap + tuckedHeight(k));
        out.cards.push(card);
        tuck(k, card, out);
        threads.push({ to: k.id, tail: [[spine, mid], [spine, card.y + card.h / 2], [card.x, card.y + card.h / 2]] });
      }
      centers.push(gx + CARD.indent + CARD.w / 2);
    } else {
      const c = place(g.box, gx, top, out);
      threads.push({ to: g.kids[0].id, tail: [[c, mid], [c, top]] });
      centers.push(c);
    }
    gx += g.w + CARD.gap;
  }
  const center = centers.length ? (centers[0] + centers.at(-1)) / 2 : x + w / 2;
  const own = { id: node.id, x: center - CARD.w / 2, y, w: CARD.w, h: tall };
  out.cards.push(own);
  if (!groups.length) tuck(node, own, out);
  for (const t of threads) out.threads.push({ from: node.id, to: t.to, points: [[center, y + tall], [center, mid], ...t.tail] });
  return center;
}

function draw(roots, stack) {
  const out = { cards: [], threads: [] };
  let x = 0;
  for (const root of roots) {
    const box = measure(root, stack);
    place(box, x, 0, out);
    x += box.w + CARD.gap * 2;
  }
  out.w = Math.max(0, ...out.cards.map((c) => c.x + c.w));
  out.h = Math.max(0, ...out.cards.map((c) => c.y + c.h));
  return out;
}

export function chart(roots, { width }) {
  let out = null;
  for (const stack of [1, 2, 3, 4, 6]) {
    out = draw(roots, stack);
    if (out.w <= width / 0.75) break;
  }
  return out;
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
  const L = CARD.line, bars = [], corners = [];
  const len = (i) => Math.abs(path[i + 1][0] - path[i][0]) + Math.abs(path[i + 1][1] - path[i][1]);
  const radius = path.slice(1, -1).map((_, i) => Math.min(CARD.corner * scale, len(i) / 2, len(i + 1) / 2));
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

export const besideArgv = (folder, address) => ["/usr/bin/python3", `${folder}/beside.py`, address];

const VIEWER = /\/agents-map\/beside\.py$/;

export function showsBeside(panes, terminals, pane, address) {
  const argv = terminals.find((x) => x.address === (panes.find((p) => p.pane === pane)?.terminal ?? ""))?.argv ?? [];
  return VIEWER.test(argv[1] ?? "") && argv[2] === address;
}

export function sidesOf(panes, terminals, tab, known) {
  const argv = new Map(terminals.map((x) => [x.address, x.argv ?? []]));
  const opened = ([program, script]) => program === "/bin/cat" || VIEWER.test(script ?? "");
  return panes.filter((p) => p.tab === tab && p.terminal && (p.pane === known || opened(argv.get(p.terminal) ?? []))).map((p) => p.pane);
}
