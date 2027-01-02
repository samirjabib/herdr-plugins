import { div, svg } from "gpui-kit";
import { v_flex, h_flex, Input } from "gpui-base";
import { exec, panes, readTextFile, run, setShared, shared } from "herdr";
import { ASK_ORGS, readAsks, seated } from "./asks.js";
import { answerText, askOf, changesOf, oddOf, orgOfDir, projectOf, remember, skillStop, stopOf, worktreeOf } from "./model.js";

export const ROLE_ICON = { boss: "role-boss", lead: "role-lead", agent: "role-agent", subagent: "role-subagent" };

const SKILLS = [
  { id: "ship", says: "Take it to review and merge" },
  { id: "qa", says: "Test the change" },
  { id: "design", says: "Judge and improve the screen" },
  { id: "judgment-day", says: "Two blind reviews" },
  { id: "workspace", says: "Find or move a project" },
  { id: "skill-audit", says: "Check a skill" },
];

const git = async (cwd, ...args) => {
  const r = await exec("git", ["--no-optional-locks", ...args], { cwd }).catch(() => null);
  return r?.code === 0 ? r.stdout : null;
};

export async function readSession(view, cx) {
  const address = view.picked;
  if (!address || view.readingSession === address) return;
  view.readingSession = address;
  try {
    const got = await exec("/bin/zsh", ["-c", '"$HOME/.local/bin/hc" get "$1" --json', "get", address]).catch(() => null);
    if (view.picked !== address) return;
    let now = null;
    if (got?.code === 0) try { now = JSON.parse(got.stdout)?.status?.msg ?? null; } catch {}
    const cwd = view.target?.address === address ? view.target.cwd : null;
    if (!cwd) return;
    const p = projectOf(cwd), place = worktreeOf(cwd);
    const [status, stat, last, doc] = await Promise.all([
      git(cwd, "status", "--porcelain"),
      git(cwd, "diff", "--shortstat", "HEAD"),
      git(cwd, "log", "-1", "--format=%s · %cr"),
      p && place ? readTextFile(`${p.base}/worktrees/${place}/odd/tasks/${place}.md`).catch(() => null) : null,
    ]);
    if (view.picked !== address) return;
    view.session = { now, changes: status === null ? null : changesOf(status, stat), last: last?.trim() || null, odd: oddOf(doc) };
    cx.notify();
  } finally { if (view.readingSession === address) view.readingSession = null; }
}

async function send(view, key, text, says, check, cx) {
  const address = view.picked;
  if (!address || view.sending.has(address)) return;
  view.sending.set(address, key);
  view.sent = null;
  cx.notify();
  let out;
  try {
    const stop = await check(address);
    const r = stop ? { code: 1, stderr: stop } : await exec("/bin/zsh", ["-c", '"$HOME/.local/bin/hc" send "$1" "$2"', "send", address, text]);
    out = r.code === 0 ? { ok: true, text: says } : { ok: false, text: (r.stderr || r.stdout || "It could not be sent").trim().split("\n")[0] };
  } catch (e) { out = { ok: false, text: String(e).split("\n")[0] }; }
  view.sending.delete(address);
  if (view.picked === address) view.sent = { ...out, key };
  cx.notify();
  return out.ok;
}

const openAsks = async (view, address) => {
  const list = view.list(), org = orgOfDir(list.find((a) => a.address === address)?.cwd);
  const got = await readAsks(exec, ASK_ORGS.includes(org) ? [org] : ASK_ORGS, null);
  return got.unread.length ? null : seated(got.items, list);
};

const runSkill = (view, skill, cx) => send(view, `skill-${skill}`, `/${skill}`, `Sent /${skill}`, async (address) => skillStop(await openAsks(view, address), address), cx);

const answers = () => shared("agents-map.answered") ?? {};

export async function answer(view, text, id, cx) {
  const address = view.picked;
  const check = async () => stopOf(view.open, address, id, answers()) ?? stopOf(await openAsks(view, address), address, id, answers());
  if (await send(view, `ask-${text}`, answerText(text, id), "Sent", check, cx)) {
    setShared("agents-map.answered", remember(answers(), id, text.trim()));
    if (view.picked === address) { view.input.set_value(""); view.draftAsk = null; }
    cx.notify();
  }
}

function goTo(address) {
  run(panes().some((p) => p.terminal === address) ? "pane.focus" : "terminal.peek", { terminal: address });
}

const heading = (t, text, side) => h_flex().pt(14).pb(6).gap(8).items_center().text_size(11.5).font_medium().text_color(t.dim)
  .child(div().flex_1().child(text)).when(Boolean(side), (el) => el.child(div().flex_none().child(side)));

const fact = (t, name, value) => h_flex().gap(10).py(2).items_start().text_size(12.5)
  .child(div().w(88).flex_none().text_color(t.dim).child(name))
  .child(div().flex_1().min_w(0).text_color(t.foreground).child(value));

function question(view, t, amber, wait, ask, since) {
  const done = ask?.here && answers()[ask.id];
  const failed = view.sent && !view.sent.ok && view.sent.key.startsWith("ask-");
  const option = (o, i) => h_flex().id(`answer-${i}`).px(11).py(8).gap(10).items_center().rounded(8).border(1).border_color(t.border).text_size(13).cursor_pointer()
    .hover((el) => el.bg(t.hover)).on_click((_e, cx) => { cx.spawn((cx) => answer(view, o.label, ask.id, cx)); })
    .child(v_flex().flex_1().min_w(0).gap(2).child(div().child(o.label)).when(Boolean(o.effect), (el) => el.child(div().text_size(12).text_color(t.muted).child(o.effect))))
    .when(o.recommended || view.sending.get(view.picked) === `ask-${o.label}`, (el) => el.child(div().flex_none().text_size(12).text_color(t.muted).child(view.sending.get(view.picked) === `ask-${o.label}` ? "Sending…" : "Recommended")));
  return v_flex().mt(14).p(12).gap(8).rounded(8).border(1).border_color(amber).text_size(13)
    .child(v_flex().gap(4).child(div().font_medium().text_color(amber).child(["Waits on you", ask && since(ask.since)].filter(Boolean).join(" · "))).child(div().child(ask?.question || wait.question)))
    .when(Boolean(done), (el) => el.child(div().text_color(t.done).child(`Sent: ${done}`)))
    .when(Boolean(ask?.here) && !done, (el) => el.children(ask.options.map(option))
      .child(div().h(34).px(11).flex().items_center().rounded(8).border(1).border_color(t.border).child(Input.new(view.input).w_full().text_size(13))))
    .when(Boolean(ask) && !ask.here, (el) => el.child(div().text_size(12.5).text_color(t.muted).child("This one is approved in its terminal.")))
    .when(Boolean(failed), (el) => el.child(div().text_size(12.5).text_color(amber).child(view.sent.text)));
}

const line = (t, icon, color, text, side) => h_flex().gap(9).h(25).items_center().text_size(13)
  .child(svg(`mods/agents-map/${icon}.svg`).size(15).flex_none().text_color(color))
  .child(div().flex_1().min_w(0).truncate().child(text))
  .when(Boolean(side), (el) => el.child(div().flex_none().text_size(12).text_color(t.muted).child(side)));

export function renderCard(view, t, { amber, entry, place, wait, color, status, since }) {
  const { agent: a, job } = entry;
  const got = view.session, odd = got?.odd;
  const ask = wait ? askOf(view.open, a.address) : null;
  view.shownAsk = ask?.here ? ask.id : null;
  const claude = a.app === "claude-code" || a.app === "claude";
  const skillSent = view.sent?.key.startsWith("skill-") ? view.sent : null;
  const main = !ask?.here;
  const frame = v_flex().id("agent-card").absolute().rounded(12).border(1).border_color(t.border).bg(t.popover).text_color(t.foreground).overflow_hidden();
  return (place.side === "right" ? frame.right(14).top(14).bottom(14).w(place.size) : frame.left(14).right(14).bottom(14).h(place.size))
    .child(h_flex().flex_none().px(16).pt(14).pb(12).gap(10).items_center().border_b(1).border_color(t.border)
      .child(svg(`mods/agents-map/${ROLE_ICON[entry.role]}.svg`).size(24).flex_none().text_color(color))
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(div().truncate().text_size(15).font_semibold().child(a.title))
        .child(div().truncate().text_size(12.5).text_color(t.muted).child([job.project, job.ticket].filter(Boolean).join(" · ") || "No project")))
      .child(div().id("card-close").size(24).rounded(6).flex().flex_none().items_center().justify_center().text_size(16).text_color(t.muted).cursor_pointer().tooltip("Close")
        .hover((el) => el.bg(t.hover).text_color(t.foreground)).on_click((_e, cx) => view.pick(null, cx)).child("×")))
    .child(v_flex().id("card-body").flex_1().min_h(0).overflow_y_scroll().px(16).pb(16)
      .when(Boolean(wait), (el) => el.child(question(view, t, amber, wait, ask, since)))
      .child(div().h(12).flex_none())
      .child(fact(t, entry.worktree ? "Worktree" : "Folder", entry.place))
      .when(Boolean(entry.startedBy), (el) => el.child(fact(t, "Started by", entry.startedBy)))
      .child(fact(t, "Now", got ? got.now ?? [status, since(a.since)].filter(Boolean).join(" ") : "Reading…"))
      .when(Boolean(got?.changes), (el) => el.child(fact(t, "Uncommitted", got.changes)))
      .when(Boolean(got?.last), (el) => el.child(fact(t, "Last commit", got.last)))
      .when(entry.subs.length > 0, (el) => el.child(heading(t, "Subagents", `${entry.subs.length} running`))
        .children(entry.subs.map((x) => line(t, "role-subagent", x.status === "working" ? t.accent : t.idle, x.title, since(x.since)))))
      .when(entry.jobs.length > 0, (el) => el.child(heading(t, "In the background"))
        .children(entry.jobs.map((x) => line(t, "terminal", t.muted, x.title, since(x.since)))))
      .when(Boolean(odd?.tasks.length), (el) => el.child(heading(t, "Steps", `${odd.done} of ${odd.tasks.length} done`))
        .child(div().h(4).mb(8).flex_none().rounded(2).bg(t.raised).child(div().h(4).rounded(2).bg(t.done).w(`${Math.round((odd.done / odd.tasks.length) * 100)}%`)))
        .children(odd.tasks.map((x, i) => h_flex().id(`task-${i}`).gap(9).py(4).items_start().text_size(13)
          .child(div().w(16).flex_none().text_color(x.state === "done" ? t.done : x.state === "running" ? t.accent : t.dim).child(x.state === "done" ? "✓" : x.state === "running" ? "●" : "○"))
          .child(div().flex_1().min_w(0).text_color(x.state === "done" ? t.muted : t.foreground).child(x.text)))))
      .when(claude, (el) => el.child(heading(t, "Skills", skillSent ? div().text_color(skillSent.ok ? t.done : amber).child(skillSent.text) : null))
        .child(h_flex().flex_wrap().gap(6).children(SKILLS.map((k) => div().id(`skill-${k.id}`).px(10).h(26).rounded(6).flex().items_center()
          .bg(t.raised).text_size(12.5).cursor_pointer().hover((x) => x.bg(t.hover)).tooltip(`${k.says}. Types /${k.id} in this session.`)
          .on_click((_e, cx) => { cx.spawn((cx) => runSkill(view, k.id, cx)); })
          .child(view.sending.get(view.picked) === `skill-${k.id}` ? "Sending…" : k.id)))))
      .when(Boolean(odd?.specs.length), (el) => el.child(heading(t, "Asked for")).children(odd.specs.map((x, i) => h_flex().id(`spec-${i}`).gap(9).py(4).items_start().text_size(12.5)
        .child(div().w(26).flex_none().text_color(t.dim).child(x.id))
        .child(div().flex_1().min_w(0).text_color(t.muted).child(x.text))))))
    .child(h_flex().flex_none().p(12).gap(8).border_t(1).border_color(t.border)
      .child(div().id("card-terminal").flex_1().h(32).rounded(7).flex().items_center().justify_center().border(1).border_color(main ? t.foreground : t.border).text_size(13).cursor_pointer()
        .bg(main ? t.foreground : t.popover).text_color(main ? t.background : t.foreground).hover((el) => el.opacity(0.85))
        .on_click(() => goTo(a.address)).child(wait && !ask?.here ? "Answer in its terminal" : "Go to its terminal"))
      .when(Boolean(job.pr), (el) => el.child(div().id("card-pr").flex_none().h(32).px(12).rounded(7).flex().items_center().border(1).border_color(t.border).text_size(13).cursor_pointer()
        .hover((x) => x.bg(t.hover)).tooltip(job.pr.url)
        .on_click(() => { exec("/bin/zsh", ["-c", '"$HOME/mac-workspace/bin/ws" open "$1"', "open", job.pr.url], { cwd: a.cwd }).catch(() => null); }).child(`PR #${job.pr.number}`))));
}
