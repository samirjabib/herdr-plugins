import { readFile, realpath } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { loginHandles } from "./orgs.mjs";

const isObject = (v) => typeof v === "object" && v !== null && !Array.isArray(v);

const untilOf = (mark) => {
  const at = typeof mark?.exhausted_until === "string" ? Date.parse(mark.exhausted_until) : NaN;
  return Number.isFinite(at) ? at : null;
};

export async function readMarks(env = process.env) {
  const file = join(env.HOME || homedir(), ".local", "state", "mac-workspace", "claude-providers.json");
  try {
    const marks = JSON.parse(await readFile(file, "utf8"));
    return isObject(marks) ? marks : {};
  } catch {
    return {};
  }
}

export async function exhaustedUntil(account, dir, { marks, providers, now = Date.now() }) {
  const handles = loginHandles(account.email);
  const names = (providers ?? []).filter((p) => handles.includes(p.login) && !p.name.startsWith("_")).map((p) => p.name);
  const folder = await realpath(dir).catch(() => dir);
  const until = [...names.map((name) => marks[name]), marks._logins?.[folder]].map(untilOf).filter((at) => at !== null && at > now);
  return until.length > 0 ? Math.max(...until) : null;
}
