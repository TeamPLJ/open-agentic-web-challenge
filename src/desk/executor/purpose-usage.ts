import { validSite, type Site } from "../../platform/common.ts";
import { createStatusTab, runStatusRead, type StatusTab, type StatusStopped } from "../../runtime/read/read-status.ts";
import { runSessionCheckedStatusRead, type SessionInput, type SessionTab } from "../../runtime/read/read-session.ts";
import { runRestoredTab } from "../../runtime/read/read-restore.ts";
import type { ReadDeps } from "../../runtime/read/read-check.ts";
import type { WritePorts } from "../write/send-write.ts";

type Write = "REPORT" | "HASH" | "PROTECT" | "CANCEL";
type Purpose = "STATUS" | Write;
type Preparation = "session" | "definition" | "number" | "reservation";
type Entry = { site: Site; purpose: Purpose; stage: Preparation | "status" | "submission"; expires: number };
type Action = {
  site: Site; purpose: Purpose; expires: number; requestId: string;
  /** The trusted owner re-reads its current login, approval and exact scope. */
  valid: () => boolean;
};
const writes = ["REPORT", "HASH", "PROTECT", "CANCEL"];

/** Accounting hooks for R11/R08 and R09. No new sending port, permissions
 * or restoration logic. The original R08 tab / R09 reserve owns the debit. */
export function purposeUsage(restored: boolean, allowed: (site: Site) => boolean, statusReads: number) {
  const status: StatusTab = createStatusTab(statusReads, []);
  const entries: Entry[] = [];
  const seen = new WeakMap<Action, Set<Preparation>>();
  const used = new WeakSet<Action>();

  function valid(action: Action) {
    try {
      return validSite(action.site) && allowed(action.site) && Number.isSafeInteger(action.expires) &&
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
    const ports: ReadDeps = { callRemote: (name, args) => {
      used.add(action);
      record(action, "status");
      return deps.callRemote(name, args);
    } };
    if (input.sessionScope || input.grantRecord.sessionScope || window) {
      if (restored || !window || !input.sessionScope || !input.grantRecord.sessionScope) return stop;
      return runSessionCheckedStatusRead(input, ports, status, window);
    }
    return restored ? runRestoredTab(input, ports, status) : runStatusRead(input, ports, status);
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

  return { prepare, readStatus, writeReserve,
    report: () => ({ statusReads: status.statusReads, entries: structuredClone(entries) }) };
}
