const LEDGER = "http://127.0.0.1:4319";
const WAIT = 20;
export const ASK_ORGS = ["cs", "ag", "personal"];

async function askedIn(exec, org) {
  try {
    const r = await exec("/usr/bin/curl", ["-sS", "--max-time", String(WAIT), `${LEDGER}/asks?org=${org}`]);
    const open = r?.code === 0 ? JSON.parse(r.stdout)?.open : null;
    return Array.isArray(open) ? open.filter((i) => i?.org === org) : null;
  } catch { return null; }
}

export async function readAsks(exec, orgs, last) {
  const read = await Promise.all(orgs.map((org) => askedIn(exec, org)));
  return {
    items: orgs.flatMap((org, n) => read[n] ?? asksIn(last?.items ?? [], org)),
    unread: orgs.filter((_, n) => !read[n]),
  };
}

export function asksIn(items, org) {
  return org === "all" ? items : items.filter((i) => i.org === org);
}

export function unreadText(asks, org, label) {
  if (!asks) return "Reading what waits on you…";
  const unread = asks.unread.filter((o) => org === "all" || o === org);
  if (!unread.length) return null;
  const all = org !== "all" || unread.length === ASK_ORGS.length;
  return `Can't read what waits on you${all ? "" : ` in ${unread.map((o) => label[o] ?? o).join(", ")}`}`;
}

export function seated(items, agents) {
  const live = new Set(agents.map((a) => a.address));
  return items.map((i) => {
    if (live.has(i.terminal) || !i.from) return i;
    const now = agents.filter((a) => a.cwd?.includes(`/mac-workspace/${i.org}/`) && a.cwd.replace(/\/$/, "").endsWith(`/worktrees/${i.from}`));
    return now.length === 1 ? { ...i, terminal: now[0].address, moved: true } : i;
  });
}
