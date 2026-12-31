const isObject = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
const isNumber = (v) => typeof v === "number" && Number.isFinite(v);

export const LIMIT_LINE = 95;
export const READING_MS = 60 * 60_000;
export const EXTRA_ON = "extra usage is on";
export const EXTRA_UNREAD = "extra usage can't be read";
export const NOT_GRANTED = "not granted in Collie Settings";
export const QUOTA_UNREAD = "plan quota can't be read";

const WINDOW_NAMES = Object.freeze({ session: "5-hour", weekly: "weekly", fable: "Fable weekly", monthly: "monthly spend" });

const emailKey = (v) => (typeof v === "string" ? v.trim().toLowerCase() : "");
const sameLogin = (a, b) => emailKey(a.email) !== "" && emailKey(a.email) === emailKey(b.email) && (a.org ?? null) === (b.org ?? null);
const sameEmail = (a, b) => emailKey(a.email) !== "" && emailKey(a.email) === emailKey(b.email);
const hasRead = (a) => isNumber(a?.usageUpdatedAt) && a.usageUpdatedAt > 0;

function otherOrganizations(account, accounts) {
  const newest = new Map();
  for (const b of accounts) {
    if (b === account || b.signedInAs || !hasRead(b) || !sameEmail(account, b) || sameLogin(account, b)) continue;
    const key = b.org ?? null;
    if (!newest.has(key) || b.usageUpdatedAt > newest.get(key).usageUpdatedAt) newest.set(key, b);
  }
  return [...newest.values()].map((b) => b.usage);
}

export function withLoginNumbers(accounts) {
  return accounts.map((account) => {
    if (account.signedInAs || !account.email) return account;
    const elsewhere = [...(account.elsewhere ?? []), ...otherOrganizations(account, accounts)];
    const a = elsewhere.length > 0 ? { ...account, elsewhere } : account;
    let best = hasRead(a) ? a : null;
    for (const b of accounts) {
      if (b === account || b.signedInAs || !hasRead(b) || !sameLogin(a, b)) continue;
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
  for (const usage of [account.usage, ...(account.elsewhere ?? [])]) {
    for (const [key, name] of Object.entries(WINDOW_NAMES)) {
      const win = usage?.[key];
      if (!isNumber(win?.percent) || win.percent < LIMIT_LINE) continue;
      if (!isNumber(win.resetsAt) || win.resetsAt > now) return name;
    }
  }
  return null;
}

function untilText(at, now) {
  const pad = (n) => String(n).padStart(2, "0");
  const d = new Date(at);
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (d.toDateString() === new Date(now).toDateString()) return time;
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${time}`;
}

const quotaIsRead = (account, now) =>
  hasRead(account) && now - account.usageUpdatedAt <= READING_MS &&
  Object.keys(WINDOW_NAMES).some((key) => isNumber(account.usage?.[key]?.percent));

export function refusal(account, now = Date.now()) {
  if (account?.granted === false) return NOT_GRANTED;
  if (!isObject(account) || (account.extraUsage !== "on" && account.extraUsage !== "off")) return EXTRA_UNREAD;
  if (account.extraUsage === "on") return EXTRA_ON;
  if (isNumber(account.exhaustedUntil) && account.exhaustedUntil > now) return `exhausted until ${untilText(account.exhaustedUntil, now)}`;
  const full = windowAtLimit(account, now);
  if (full) return `at its ${full} limit`;
  return quotaIsRead(account, now) ? null : QUOTA_UNREAD;
}

export function refusalIn(accounts, id, now = Date.now()) {
  return refusal(withLoginNumbers(accounts).find((a) => a.id === id), now);
}

export function needsReading(accounts, id, now = Date.now()) {
  const account = withLoginNumbers(accounts).find((a) => a.id === id);
  return Boolean(account) && !quotaIsRead(account, now) && refusal({ ...account, usage: null, elsewhere: [] }, now) === QUOTA_UNREAD;
}

export function blockedLabel(account, now = Date.now()) {
  const why = refusal(account, now);
  return why && why !== QUOTA_UNREAD ? why.charAt(0).toUpperCase() + why.slice(1) : null;
}
