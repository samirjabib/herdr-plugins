import { QUOTA_UNREAD, refusalIn } from "../quota-gate.js";
import { failure, rebuildContract } from "./files.mjs";
import { readAccountNow } from "./usage.mjs";

export const EXIT_REFUSED = 12;

export async function refusalOf(home, id) {
  const why = refusalIn((await rebuildContract(home)).accounts, id);
  if (why !== QUOTA_UNREAD) return why;
  await readAccountNow(home, id);
  return refusalIn((await rebuildContract(home)).accounts, id);
}

export const refusedText = (label, why) => `${label}: ${why}. No session moves to it, never on extra usage.`;

export async function requireQuota(home, id, label) {
  const why = await refusalOf(home, id);
  if (why) throw failure(refusedText(label, why), EXIT_REFUSED);
}
