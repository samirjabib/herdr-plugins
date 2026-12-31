// One active account per mac-workspace org (odd/tasks/autoswitch-orgs.md S1).
//
// mac-workspace keeps its projects in ~/mac-workspace/<org>/ (cs, ag,
// personal) and lists each org's Claude accounts in
// harness/claude-profiles.tsv (`name<TAB>org<TAB>dir<TAB>default`). A saved
// account belongs to the org of the row whose dir is its config dir (System
// default's is ~/.claude). The pools:
//   every org  the accounts of its own rows, never another org's folder; an
//              unlisted folder is no one's. With providers.tsv, only those
//              whose login it grants to the org.
// Each org has its own active account, `active.<org>` in the state folder
// (the `active` file's format: the exact config dir, "" for System default).
// An org with no such file, or one naming an account outside its pool,
// follows the global `active` when that account is in its pool, else it has
// none (the mac-workspace shim then runs the org's default). The launcher
// (bin/claude) reads the same files, by the folder's org.
//
// Without the tsv (another Mac layout, the tests' sandboxes) there are no
// pools: readProfiles is null and everything stays global, as before.
//
// Providers (autoswitch-providers, local-165): mac-workspace now lists each
// Claude account as a provider in harness/providers.tsv
// (`name<TAB>login<TAB>orgs`, login = the email's local part or its domain's
// first label, never an email). `orgs` is Samir's grant, changed in Collie
// Settings, Claude accounts: any org may run on any account granted to it
// (Samir 2026-12-30), cs and ag at once too. Only the account crosses: the
// folder stays the org's own. A login no row names is no org's.
//
// A terminal's org comes from its folder: the first part of its path under
// ~/mac-workspace, when it is cs, ag or personal (the org folder itself too).

import { readFile, realpath, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { join, sep } from "node:path";
import { FILES } from "./paths.mjs";
import { writeAtomic } from "./files.mjs";

export const ORGS = Object.freeze(["cs", "ag", "personal"]);
export const GROUP_ACCOUNTS = "group-accounts";

const userHome = (env) => env.HOME || homedir();

// The mac-workspace root: $CLAUDE_ACCOUNTS_WORKSPACE, else ~/mac-workspace.
export const workspaceRoot = (env = process.env) => env.CLAUDE_ACCOUNTS_WORKSPACE || join(userHome(env), "mac-workspace");

export const profilesFile = (env = process.env) => join(workspaceRoot(env), "harness", "claude-profiles.tsv");

export const providersFile = (env = process.env) => join(workspaceRoot(env), "harness", "providers.tsv");

export const orgActiveFile = (org) => `${FILES.active}.${org}`;

const expand = (dir, env) => (dir === "~" ? userHome(env) : dir.startsWith("~/") ? join(userHome(env), dir.slice(2)) : dir);

// Parses the tsv text: [{ name, org, dir }], dirs with ~ expanded, plus
// `isDefault: true` on a row whose default column is yes (the org's own
// account, local-215). Comments, the header and rows of an unknown org are
// skipped.
export function parseProfiles(text, env = process.env) {
  const rows = [];
  for (const line of String(text).split("\n")) {
    if (!line.trim() || line.startsWith("#")) continue;
    const [name, org, dir, isDefault] = line.split("\t").map((s) => (s ?? "").trim());
    if (!name || !dir || !ORGS.includes(org)) continue;
    rows.push({ name, org, dir: expand(dir, env), ...(isDefault === "yes" ? { isDefault: true } : {}) });
  }
  return rows;
}

// providers.tsv's rows: [{ name, login, orgs }], orgs limited to ORGS.
export function parseProviders(text) {
  const rows = [];
  for (const line of String(text).split("\n")) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    const [name, login, orgList] = line.split("\t").map((s) => (s ?? "").trim());
    if (!name || !login || name.toLowerCase() === "name" || login.includes("@")) continue;
    const orgs = (orgList ?? "").split(",").map((s) => s.trim()).filter((o) => ORGS.includes(o));
    rows.push({ name, login: login.toLowerCase(), orgs: [...new Set(orgs)] });
  }
  return rows;
}

export async function readProfileDirs(env = process.env) {
  const text = await readFile(profilesFile(env), "utf8").catch(() => "");
  return text.split("\n").filter((line) => line.trim() && !line.startsWith("#"))
    .map((line) => line.split("\t").map((s) => s.trim()))
    .filter(([name, , dir]) => name !== "name" && dir)
    .map(([, , dir]) => expand(dir, env));
}

// The tsv's rows, or null when there is no tsv. With providers.tsv the array
// carries its rows as `providers` (they decide the pools, orgsOfAccount).
export async function readProfiles(env = process.env) {
  const text = await readFile(profilesFile(env), "utf8").catch(() => null);
  if (text === null) return null;
  const rows = parseProfiles(text, env);
  const providers = await readFile(providersFile(env), "utf8").catch(() => null);
  // A file with no rows decides nothing: the dirs keep deciding.
  const parsed = providers === null ? [] : parseProviders(providers);
  if (parsed.length > 0) rows.providers = parsed;
  return rows;
}

// The handles an email answers to: its local part and its domain's first label.
export function loginHandles(email) {
  const at = typeof email === "string" ? email.toLowerCase().lastIndexOf("@") : -1;
  if (at <= 0) return [];
  const e = email.toLowerCase();
  return [e.slice(0, at), e.slice(at + 1).split(".")[0]].filter(Boolean);
}

// The orgs an account serves: its folder's profile row (narrowed by its
// login's provider), else, with a tsv of no rows, by providers.tsv alone.
export function orgsOfAccount(account, rows, env = process.env) {
  // An adopted claude-profiles.tsv row serves its own row's org only, and only
  // while its login is granted to it (no org ever gets another org's dir).
  if (account.profileOrg) {
    const granted = Array.isArray(rows?.providers) ? byProvider(account, rows.providers) : new Set(ORGS);
    return new Set(ORGS.includes(account.profileOrg) && granted.has(account.profileOrg) ? [account.profileOrg] : []);
  }
  // claude-login-accounts pools (Samir 2026-12-01: "ag usa samireveloper96 y
  // samiruseclaue, personal usa las 3, y cs de cs"): once the tsv lists dirs,
  // an account serves only the org of the row its folder is, narrowed by its
  // login's provider when providers.tsv names one. A folder no row lists
  // (Herdr's own homes, whose links point at ~/.claude) is in no org's pool:
  // a switch into it would resume on another org's transcripts.
  if (Array.isArray(rows) && rows.length > 0) {
    const own = orgOfAccount(account, rows, env);
    if (!own) return new Set();
    if (!Array.isArray(rows.providers)) return new Set([own]);
    return byProvider(account, rows.providers).has(own) ? new Set([own]) : new Set();
  }
  if (Array.isArray(rows?.providers)) {
    const granted = byProvider(account, rows.providers);
    return granted.has("cs") && granted.has("ag") ? new Set([...granted].filter((o) => o === "personal")) : granted;
  }
  const own = orgOfAccount(account, rows, env);
  return new Set(own ? [own] : []);
}

export function isGranted(account, rows, env = process.env) {
  if (!account.email || !Array.isArray(rows?.providers)) return true;
  const granted = byProvider(account, rows.providers);
  const own = account.profileOrg ?? orgOfAccount(account, rows, env);
  return own ? granted.has(own) : granted.size > 0;
}

export async function poolAt(cwd, accounts, env = process.env) {
  const rows = await readProfiles(env);
  const org = rows?.length > 0 || rows?.providers ? await orgOfCwd(cwd, env) : null;
  return org ? { org, ids: poolOf(org, accounts, rows, env) } : null;
}

// The orgs an account's login may fuel by providers.tsv.
function byProvider(account, providers) {
  // Fail closed: an email whose handles name several rows (its local part
  // one provider, its domain another, or a login listed twice) serves only
  // the orgs every one of those rows allows, never one picked by file order.
  const handles = loginHandles(account.email);
  const matched = providers.filter((p) => handles.includes(p.login));
  if (matched.length === 0) return new Set();
  return new Set(matched[0].orgs.filter((o) => matched.every((p) => p.orgs.includes(o))));
}

// The folder an account's Claude runs on: ~/.claude for System default.
const folderOf = (account, env) => (account.isDefault ? join(userHome(env), ".claude") : account.configDir);

// The org of an account by its folder's tsv row, or null.
export function orgOfAccount(account, rows, env = process.env) {
  const dir = folderOf(account, env);
  return rows.find((r) => r.dir === dir)?.org ?? null;
}

// The ids of an org's pool, from knownAccounts' list. With providers.tsv:
// the accounts whose provider serves the org (System default included only
// that way). Without it: cs and ag their dirs' accounts, personal every
// listed one and System default.
export function poolOf(org, accounts, rows, env = process.env) {
  const fits = (a) => {
    if (a.profileOrg || Array.isArray(rows?.providers) || rows?.length > 0) return orgsOfAccount(a, rows, env).has(org);
    const own = orgOfAccount(a, rows, env);
    return org === "personal" ? own !== null || a.isDefault : own === org;
  };
  return new Set(accounts.filter(fits).map((a) => a.id));
}

// The org of a folder, from its path under the workspace root, or null.
// Both spellings count: as given and with links resolved.
export async function orgOfCwd(cwd, env = process.env) {
  if (typeof cwd !== "string" || !cwd) return null;
  const root = workspaceRoot(env);
  const roots = [root, await realpath(root).catch(() => root)];
  const paths = [cwd, await realpath(cwd).catch(() => cwd)];
  for (const r of roots) {
    for (const p of paths) {
      if (!p.startsWith(r + sep)) continue;
      // The org's folder or anything inside it, as the launcher and
      // mac-workspace's shim read it: <root>/<org>[/<x>] (an org's
      // orchestrator runs in the org folder itself, local-39).
      const [first] = p.slice(r.length + 1).split(sep);
      if (ORGS.includes(first)) return first;
    }
  }
  return null;
}

// The orgs group-accounts pins to one folder (bin/claude's rule 0): their
// Claudes never follow a switch, so they never switch automatically.
export async function pinnedOrgs(home) {
  const text = await readFile(join(home, GROUP_ACCOUNTS), "utf8").catch(() => "");
  const out = new Set();
  for (const line of text.split("\n")) {
    if (!line || line.startsWith("#")) continue;
    const [group, folder] = line.split("\t");
    if (ORGS.includes(group) && folder) out.add(group);
  }
  return out;
}

// { cs: "<dir>" | undefined, ... }: each org's file as written (undefined:
// no file).
export async function readOrgActives(home) {
  const out = {};
  for (const org of ORGS) {
    const raw = await readFile(join(home, orgActiveFile(org)), "utf8").catch(() => undefined);
    out[org] = raw === undefined ? undefined : raw.split("\n")[0];
  }
  return out;
}

const idOfDir = (dir, accounts) => (dir === "" ? "default" : (accounts.find((a) => !a.isDefault && a.configDir === dir)?.id ?? null));

// The account of an org's default tsv row (`default yes`), or null. Never
// System default (~/.claude, cs's row): it keeps the rule above (cs's pool is
// that one account, nothing to switch to).
function defaultOf(org, accounts, rows, env) {
  const row = Array.isArray(rows) ? rows.find((r) => r.org === org && r.isDefault) : null;
  return row ? (accounts.find((a) => !a.isDefault && a.configDir === row.dir)?.id ?? null) : null;
}

// The account each org's Claudes start on (the pure rule above):
// { cs: id | null, ag: ..., personal: ..., none: <global active> }.
// local-215 S3: an org with no file of its own whose global account is not in
// its pool runs on its default row's account, as the mac-workspace shim does:
// it has an active account, so it switches when that one fills up (personal
// had none while the global account was ag's dir, and never switched).
export function effectiveActives({ known, rows, orgDirs, env = process.env }) {
  const out = { none: known.active };
  for (const org of ORGS) {
    const pool = poolOf(org, known.accounts, rows, env);
    const own = orgDirs[org] === undefined ? null : idOfDir(orgDirs[org], known.accounts);
    const def = defaultOf(org, known.accounts, rows, env);
    out[org] = own && pool.has(own) ? own : pool.has(known.active) ? known.active : def && pool.has(def) ? def : null;
  }
  return out;
}

// Writes org's active file: the account's exact folder ("" for System default).
export async function writeOrgActive(home, org, account) {
  await writeAtomic(join(home, orgActiveFile(org)), account.isDefault ? "" : (account.configDir ?? ""));
}

export async function removeOrgActive(home, org) {
  await rm(join(home, orgActiveFile(org)), { force: true });
}

// The orgs (and "none", outside any org) whose Claudes went from `from` to
// `to` between two effectiveActives readings.
export function movedScopes(before, after, from, to) {
  return new Set(Object.keys(after).filter((k) => before[k] === from && after[k] === to));
}
