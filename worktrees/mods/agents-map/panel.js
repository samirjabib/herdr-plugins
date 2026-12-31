import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { closeOverlay, exec, props, readTextFile, setShared } from "herdr";
import { changesOf, oddOf, projectOf, worktreeOf } from "./model.js";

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
  if (view.readingSession) return;
  view.readingSession = true;
  try {
    const { address, cwd } = props().session;
    const p = projectOf(cwd), place = worktreeOf(cwd);
    const got = await exec("/bin/zsh", ["-c", '"$HOME/.local/bin/hc" get "$1" --json', "get", address]).catch(() => null);
    let now = null;
    if (got?.code === 0) try { now = JSON.parse(got.stdout)?.status?.msg ?? null; } catch {}
    const [status, stat, last, doc] = await Promise.all([
      git(cwd, "status", "--porcelain"),
      git(cwd, "diff", "--shortstat", "HEAD"),
      git(cwd, "log", "-1", "--format=%s · %cr"),
      p && place ? readTextFile(`${p.base}/worktrees/${place}/odd/tasks/${place}.md`).catch(() => null) : null,
    ]);
    view.session = { now, changes: status === null ? null : changesOf(status, stat), last: last?.trim() || null, odd: oddOf(doc) };
    cx.notify();
  } finally { view.readingSession = false; }
}

async function runSkill(view, skill, cx) {
  if (view.sending) return;
  view.sending = skill;
  view.sent = null;
  cx.notify();
  const r = await exec("/bin/zsh", ["-c", '"$HOME/.local/bin/hc" send "$1" "$2"', "send", props().session.address, `/${skill}`]).catch((e) => ({ code: 1, stderr: String(e) }));
  view.sending = null;
  view.sent = r.code === 0 ? { ok: true, text: `Sent /${skill}` } : { ok: false, text: (r.stderr || r.stdout || "It could not be sent").trim().split("\n")[0] };
  cx.notify();
}

const heading = (t, text, side) => h_flex().pt(14).pb(6).gap(8).items_center().text_size(11.5).font_medium().text_color(t.dim)
  .child(div().flex_1().child(text)).when(Boolean(side), (el) => el.child(div().flex_none().child(side)));

const fact = (t, name, value) => h_flex().gap(10).py(2).items_start().text_size(12.5)
  .child(div().w(88).flex_none().text_color(t.dim).child(name))
  .child(div().flex_1().min_w(0).text_color(t.foreground).child(value));

export function renderPanel(view, t, yellow) {
  const s = props().session;
  const got = view.session;
  const odd = got?.odd;
  const close = () => closeOverlay(props().overlay);
  const button = (id, label, act) => div().id(id).px(10).h(26).rounded(6).flex().flex_none().items_center().border(1).border_color(t.border).text_size(12.5)
    .cursor_pointer().text_color(t.foreground).hover((el) => el.bg(t.hover)).on_click(act).child(label);
  return v_flex().size_full().bg(t.popover).text_color(t.foreground)
    .child(h_flex().px(18).pt(16).pb(12).gap(10).items_center().border_b(1).border_color(t.border)
      .child(v_flex().flex_1().min_w(0).gap(3)
        .child(div().truncate().text_size(15).font_semibold().child(s.title))
        .child(div().truncate().text_size(12.5).text_color(t.muted).child([s.project, s.ticket, s.pr && `#${s.pr.number}`].filter(Boolean).join(" · ") || "No project")))
      .when(Boolean(s.pr), (el) => el.child(button("panel-pr", "Open PR", () => { exec("/bin/zsh", ["-c", '"$HOME/mac-workspace/bin/ws" open "$1"', "open", s.pr.url], { cwd: s.cwd }).catch(() => null); })))
      .child(button("panel-terminal", "Open terminal", () => { setShared("agents-map.open", { address: s.address, at: Date.now() }); close(); })))
    .child(v_flex().id("panel-body").flex_1().min_h(0).overflow_y_scroll().px(18).pb(18)
      .when(Boolean(s.question), (el) => el.child(v_flex().mt(14).p(10).gap(3).rounded(8).border(1).border_color(yellow).text_size(13)
        .child(div().font_medium().text_color(yellow).child("Waits on you")).child(div().child(s.question))))
      .child(heading(t, "Now"))
      .child(fact(t, "Doing", got ? got.now ?? s.status : "Reading…"))
      .when(Boolean(got?.changes), (el) => el.child(fact(t, "Uncommitted", got.changes)))
      .when(Boolean(got?.last), (el) => el.child(fact(t, "Last commit", got.last)))
      .child(heading(t, "Skills", view.sent ? div().text_color(view.sent.ok ? t.done : yellow).child(view.sent.text) : null))
      .when(!s.claude, (el) => el.child(div().text_size(12.5).text_color(t.dim).child("Skills run in Claude sessions only.")))
      .when(s.claude, (el) => el.child(h_flex().flex_wrap().gap(6).children(SKILLS.map((k) => div().id(`skill-${k.id}`).px(10).h(26).rounded(6).flex().items_center()
        .bg(t.raised).text_size(12.5).cursor_pointer().hover((x) => x.bg(t.hover)).tooltip(`${k.says}. Types /${k.id} in this session.`)
        .on_click((_e, cx) => { cx.spawn((cx) => runSkill(view, k.id, cx)); })
        .child(view.sending === k.id ? "Sending…" : k.id)))))
      .child(heading(t, "ODD", odd?.tasks.length ? `${odd.done} of ${odd.tasks.length} done` : null))
      .when(Boolean(got) && !odd, (el) => el.child(div().text_size(12.5).text_color(t.dim).child("No feature doc in this folder.")))
      .when(Boolean(odd?.tasks.length), (el) => el.child(div().h(4).mb(8).rounded(2).bg(t.raised).child(div().h(4).rounded(2).bg(t.done).w(`${Math.round((odd.done / odd.tasks.length) * 100)}%`))))
      .children((odd?.tasks ?? []).map((x, i) => h_flex().id(`task-${i}`).gap(9).py(4).items_start().text_size(13)
        .child(div().w(16).flex_none().text_color(x.state === "done" ? t.done : x.state === "running" ? t.accent : t.dim).child(x.state === "done" ? "✓" : x.state === "running" ? "●" : "○"))
        .child(div().w(26).flex_none().text_color(t.dim).child(x.id))
        .child(div().flex_1().min_w(0).text_color(x.state === "done" ? t.muted : t.foreground).child(x.text))))
      .when(Boolean(odd?.specs.length), (el) => el.child(heading(t, "Asked for")).children(odd.specs.map((x, i) => h_flex().id(`spec-${i}`).gap(9).py(4).items_start().text_size(12.5)
        .child(div().w(26).flex_none().text_color(t.dim).child(x.id))
        .child(div().flex_1().min_w(0).text_color(t.muted).child(x.text))))));
}
