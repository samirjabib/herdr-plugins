const isObject = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
const isNumber = (v) => typeof v === "number" && Number.isFinite(v);

export const LIMIT_LINE = 95;
export const READING_MS = 60 * 60_000;
export const EXTRA_ON = "extra usage is on";
export const EXTRA_UNREAD = "extra usage can't be read";
export const QUOTA_UNREAD = "plan quota can't be read";

const WINDOW_NAMES = Object.freeze({ session: "5-hour", weekly: "weekly", fable: "Fable weekly", monthly: "monthly spend" });

const emailKey = (v) => (typeof v === "string" ? v.trim().toLowerCase() : "");
const sameLogin = (a, b) => emailKey(a.email) !== "" && emailKey(a.email) === emailKey(b.email) && (a.org ?? null) === (b.org ?? null);
const hasRead = (a) => isNumber(a?.usageUpdatedAt) && a.usageUpdatedAt > 0;

export function withLoginNumbers(accounts) {
  return accounts.map((a) => {
    if (a.signedInAs || !a.email) return a;
    let best = hasRead(a) ? a : null;
    for (const b of accounts) {
      if (b === a || b.signedInAs || !hasRead(b) || !sameLogin(a, b)) continue;
      if (!best || b.usageUpdatedAt > best.usageUpdatedAt) best = b;
    }
    if (!best || best === a) return a;
    return { ...a, usage: best.usage, usageUpdatedAt: best.usageUpdatedAt, error: best.error ?? null };
  });
}

export function extraUsageSettings(logins) {
  const byEmail = new Map();
  for (const login of logins) {
    const email = emailKey(login?.email);
    if (!email || typeof login.extraUsage !== "boolean") continue;
    byEmail.set(email, [...(byEmail.get(email) ?? []), login]);
  }
  const outdated = (on, all) =>
    isNumber(on.fetchedAt) && Boolean(on.orgUuid) &&
    all.some((l) => !l.extraUsage && isNumber(l.fetchedAt) && l.fetchedAt > on.fetchedAt && l.orgUuid === on.orgUuid);
  return new Map([...byEmail].map(([email, all]) => [email, all.some((l) => l.extraUsage && !outdated(l, all))]));
}

export function extraUsageOf(login, settings) {
  if (settings.get(emailKey(login?.email)) === true) return "on";
  return typeof login?.extraUsage === "boolean" ? "off" : null;
}

function windowAtLimit(account, now) {
  for (const [key, name] of Object.entries(WINDOW_NAMES)) {
    const win = account.usage?.[key];
    if (!isNumber(win?.percent) || win.percent < LIMIT_LINE) continue;
    if (!isNumber(win.resetsAt) || win.resetsAt > now) return name;
  }
  return null;
}

const quotaIsRead = (account, now) =>
  hasRead(account) && now - account.usageUpdatedAt <= READING_MS &&
  Object.keys(WINDOW_NAMES).some((key) => isNumber(account.usage?.[key]?.percent));

export function refusal(account, now = Date.now()) {
  if (!isObject(account) || (account.extraUsage !== "on" && account.extraUsage !== "off")) return EXTRA_UNREAD;
  if (account.extraUsage === "on") return EXTRA_ON;
  const full = windowAtLimit(account, now);
  if (full) return `at its ${full} limit`;
  return quotaIsRead(account, now) ? null : QUOTA_UNREAD;
}

export function refusalIn(accounts, id, now = Date.now()) {
  return refusal(withLoginNumbers(accounts).find((a) => a.id === id), now);
}

export function blockedLabel(account, now = Date.now()) {
  const why = refusal(account, now);
  return why && why !== QUOTA_UNREAD ? why.charAt(0).toUpperCase() + why.slice(1) : null;
}
