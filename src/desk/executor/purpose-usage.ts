import { decidingWithdrawal } from "../decision.ts";
import { allowance, siteLimits } from "./allowance.ts";
import { validSite, type Site } from "../../platform/common.ts";
import { createStatusTab, runStatusRead, statusRetries, type StatusStopped } from "../../runtime/read/read-status.ts";
import { runSessionCheckedStatusRead, type SessionInput, type SessionTab } from "../../runtime/read/read-session.ts";
import { runRestoredTab } from "../../runtime/read/read-restore.ts";
import type { ReadDeps } from "../../runtime/read/read-check.ts";
import type { WritePorts } from "../write/send-write.ts";

type Write = "REPORT" | "HASH" | "PROTECT" | "CANCEL";
type Purpose = "STATUS" | Write;
type Preparation = "manifest" | "session" | "definition" | "number" | "reservation";
type Entry = { site: Site; purpose: Purpose; stage: Preparation | "status" | "submission"; expires: number };
type Action = {
  site: Site; purpose: Purpose; expires: number; requestId: string;
  /** The trusted owner re-reads its current login, approval and exact scope. */
  valid: () => boolean;
  restoreOnce?: boolean;
  manualRecheck?: boolean;
};
const writes = ["REPORT", "HASH", "PROTECT", "CANCEL"];

/** Accounting hooks for R11/R08 and R09. The original R08 tab / R09 reserve owns the debit. */
export function purposeUsage(restored: boolean, allowed: (site: Site) => boolean, statusReads: number, sites = siteLimits()) {
  const status = createStatusTab(statusReads, []);
  const listeners = new Set<() => void>();
  // Replenishing a shared balance must not restart an automatic check
  // authorized before another number consumed the last unit.
  const windows = new WeakMap<SessionTab, number>();
  const generation = { SOCIAL: 0, VIDEO: 0 };
  sites.subscribe((site, blocked) => { if (blocked) generation[site]++; });
  function statusChanged() {
    queueMicrotask(() => { for (const listener of listeners) listener(); });
  }
  const checks = allowance(statusReads, () => status.statusReads, amount => {
    generation.SOCIAL++;
    generation.VIDEO++;
    status.statusReads += amount;
    statusChanged();
  }, restored);
  function submissions(initial: number, used: () => number) {
    let limit = initial;
    return allowance(initial, () => limit - used(), amount => { limit += amount; }, restored);
  }
  const rechecked = new Set<string>();
  const entries: Entry[] = [];
  const seen = new WeakMap<Action, Set<Preparation>>();
  const used = new WeakSet<Action>();

  function statusState(site: Site, requestId: string) {
    return { restored, statusReads: status.statusReads, spent: [...status.spent],
      retries: statusRetries(status, site, requestId), rechecked: rechecked.has(JSON.stringify([site, requestId])) };
  }

  function valid(action: Action) {
    try {
      return !decidingWithdrawal() && validSite(action.site) && sites.allows(action.site) && allowed(action.site) && Number.isSafeInteger(action.expires) &&
        (action.purpose === "STATUS" || (!restored && writes.includes(action.purpose))) &&
        !used.has(action) && action.valid() === true && Date.now() < action.expires;
    } catch { return false; }
  }
  function record({ site, purpose, expires }: Action, stage: Entry["stage"]) {
    entries.push({ site, purpose, stage, expires });
  }

  // One tab-held action per user decision. The caller starts the required
  // preparation synchronously in the same turn, only on true.
  function prepare(action: Action, stage: Preparation) {
    if (!valid(action) || (action.purpose === "STATUS" && (stage === "number" || stage === "reservation"))) return false;
    const completed = seen.get(action) ?? new Set();
    if (completed.has(stage)) return false;
    seen.set(action, completed.add(stage));
    record(action, stage);
    return true;
  }

  /** R11 provides a checked input. A single R08 tab is used across all
   * status methods. Never offer the status transport to a public action. */
  async function readStatus(action: Action, input: SessionInput, deps: ReadDeps, window?: SessionTab) {
    const stop: StatusStopped = { state: "STOP", calls: 0 };
    if (action.purpose !== "STATUS" || !valid(action) || input.restored !== restored ||
        action.site !== input.site || !action.requestId || action.requestId !== input.args?.requestId ||
        input.action !== "report_status" || input.grantRecord?.purposes.length !== 1 ||
        input.grantRecord.requestIds.length !== 1 || input.grantRecord.sites.length !== 1) return stop;
    const key = JSON.stringify([action.site, action.requestId]);
    if (action.manualRecheck && (rechecked.has(key) || window)) return stop;
    if (action.restoreOnce && (!restored || window || !seen.get(action)?.has("session") || input.statusReads !== 1)) return stop;
    const ports: ReadDeps = { callRemote: (name, args) => {
      used.add(action);
      if (action.manualRecheck) rechecked.add(key);
      record(action, "status");
      statusChanged();
      return deps.callRemote(name, args);
    } };
    if (input.sessionScope || input.grantRecord.sessionScope || window) {
      if (restored || !window || !input.sessionScope || !input.grantRecord.sessionScope) return stop;
      const current = generation[action.site];
      if (windows.has(window) && windows.get(window) !== current) return stop;
      windows.set(window, current);
      return runSessionCheckedStatusRead(input, ports, status, window);
    }
    if (!restored) return runStatusRead(input, ports, status);
    if (!action.restoreOnce || status.statusReads !== 0) return runRestoredTab(input, ports, status);
    // A selected pair with fresh consent funds this call only. R08 checks and
    // spends synchronously. A STOP must not leave credit for a different pair.
    status.statusReads = 1;
    try { return runRestoredTab(input, ports, status); }
    finally { status.statusReads = 0; }
  }

  /** R09 still checks the original tab/approval and consumes the approval
   * and attempt in its own atomic reserve. Failed reservations cost zero. */
  function writeReserve(action: Action, reserve: WritePorts["reserve"]): WritePorts["reserve"] {
    return request => {
      if (action.purpose === "STATUS" || request.attempt.purpose !== action.purpose ||
          request.attempt.site !== action.site || request.attempt.requestId !== action.requestId || !valid(action)) return null;
      const result = reserve(request);
      if (result) {
        used.add(action);
        record(action, "submission");
      }
      return result;
    };
  }

  return { prepare, statusState, readStatus, writeReserve, checks, submissions, sites,
    onStatusChange(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    report: () => ({ statusReads: status.statusReads, entries: structuredClone(entries) }) };
}
