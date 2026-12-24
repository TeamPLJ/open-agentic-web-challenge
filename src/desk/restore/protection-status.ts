import { exact, positive, type Site } from "../../platform/common.ts";
import { canProtect } from "../../platform/enroll/index.ts";
import { isCancelContext, isCancelReply, isLookupFailure, validCancelScope,
  type CancelScope, type CancelViewer } from "../../runtime/read/cancel-reply.ts";
import { planStatusCheck } from "../../runtime/recover/plan-status-check.ts";
import type { History } from "../../runtime/recover/types.ts";
import type { purposeUsage } from "../executor/purpose-usage.ts";
import { issueGrant } from "../grants/issue-grant.ts";
import type { protectionPort } from "../write/protection-channel.ts";
import type { Attempt } from "../write/send-write.ts";
import { verifySite, type StatusLogin } from "./status-channel.ts";

export function selectedRegistration(raw: unknown, login: StatusLogin, site: Site, caseId: string) {
  if (!raw || typeof raw !== "object" || !exact(raw, ["site", "registration", "requestId", "receiptId",
      ...("reason" in raw ? ["reason"] : []), ...("cancelRequestId" in raw ? ["cancelRequestId"] : [])]) ||
      raw.site !== site || login.site !== site) return;
  const scope = { caseId, site, session: login.session, epoch: Number(login.session.split(".").at(-1)), account: login.account, space: login.space,
    registration: raw.registration, protectionRequestId: raw.requestId, protectionReceiptId: raw.receiptId,
    cancelRequestId: raw.cancelRequestId };
  if (!validCancelScope(scope)) return;
  const reason = raw.reason;
  if (reason !== undefined && (typeof reason !== "string" || !canProtect(site, reason))) return;
  return { scope: scope as CancelScope, reason };
}

// Only R08 may spend the fresh STATUS permission. A selection cannot create a
// delivery attempt or replenish the allowance by reopening the site window.
export function protectionStatus(usage: ReturnType<typeof purposeUsage>) {
  const histories = new Map<string, History>();
  async function check(scope: CancelScope, purpose: "PROTECT" | "CANCEL", port: ReturnType<typeof protectionPort>,
      signal: AbortSignal, current: () => boolean, attempt?: Attempt) {
    const { caseId, site, session, account, registration, space } = scope;
    const requestId = purpose === "PROTECT" ? scope.protectionRequestId : scope.cancelRequestId;
    if (!requestId || !validCancelScope(scope)) return;
    const key = JSON.stringify([space, site, account, requestId]);
    const history = histories.get(key) ?? "UNKNOWN";
    const ref = { site, requestId };
    const valid = () => !signal.aborted && current();
    const action = { ...ref, purpose: "STATUS" as const, expires: Date.now() + 60000,
      valid, manualRecheck: history === "NOT_FOUND" };
    const balance = usage.statusState(site, requestId);
    if (balance.restored || !balance.statusReads || (action.manualRecheck && (!attempt || balance.rechecked)) ||
        (history === "LOOKUP_FAILED" && balance.retries)) return { kind: "blocked" } as const;
    if (!usage.prepare(action, "session")) return;
    await verifySite(site, AbortSignal.any([signal, AbortSignal.timeout(6000)]), stage => usage.prepare(action, stage));
    if (!valid()) return;
    const now = Date.now();
    const grantRecord = issueGrant({ caseId, account, session, sites: [site], requestIds: [requestId],
      purposes: ["STATUS"], grant: crypto.randomUUID(), consents: { statusCheck: true }, sameTab: true, now });
    const { spent, retries, rechecked } = usage.statusState(site, requestId);
    const retry = history === "LOOKUP_FAILED";
    const cancel = { scope, purpose, readOnly: !attempt };
    const plan = planStatusCheck({ ...ref, caseId, session, account, cancel, history, attempt,
      requests: attempt ? [ref] : [], readOnlyRequests: attempt ? [] : [ref], newGrant: grantRecord,
      login: true, sameTab: true, fresh: true, now, spent, retry, retries, rechecked, manualRecheck: action.manualRecheck });
    if ("state" in plan) return { kind: "blocked" } as const;
    let version: number | undefined;
    let tag: string | undefined;
    const viewer = (): CancelViewer | undefined => valid() ? { caseId, site, account, session, space, registration,
      epoch: scope.epoch, role: "VIEWER", owner: account, version } : undefined;
    const result = await usage.readStatus(action, { ...plan, viewer, retry, restored: false, remaining: 0, caseId,
      session, account, now, spent, grantRecord, manifest: true, discovery: true, execute: true,
      bound: true, active: grantRecord.active, ready: true }, { callRemote: async () => {
      const protect = purpose === "PROTECT";
      const raw = await port.read({ kind: protect ? "context" : "status", requestId }, signal);
      if (!exact(raw, protect ? ["reply", "version", "tag"] : ["reply"])) return;
      if (positive(raw.version)) version = raw.version;
      if (typeof raw.tag === "string" && raw.tag) tag = raw.tag;
      return raw.reply;
    } });
    const live = viewer();
    if (!("reply" in result) || !live) return;
    const { reply } = result;
    if (isLookupFailure(reply)) {
      const code = history === "NOT_FOUND" ? history : reply.code;
      histories.set(key, code);
      const left = usage.statusState(site, requestId);
      const canRetry = left.statusReads > 0 && (code === "NOT_FOUND" ? !!attempt && !left.rechecked : !left.retries);
      return { kind: "failed", retry: canRetry } as const;
    }
    if (purpose === "PROTECT") {
      if (!tag || !isCancelContext(reply, scope, live)) return;
      histories.set(key, "RESOLVED");
      return { kind: "protection", context: reply, viewer: live, tag } as const;
    }
    if (!isCancelReply(reply, scope, live)) return;
    if (reply.code === "AWAITING_CLOSE") histories.set(key, reply.code);
    else histories.delete(key);
    return { kind: "cancellation", reply, viewer: live } as const;
  }
  return { check };
}
