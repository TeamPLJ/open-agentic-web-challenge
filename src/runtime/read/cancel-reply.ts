import { isPlainRecord } from "../../desk/eligibility/check-eligibility.ts";
import { confirmCancellation, matchesReceipt } from "../../platform/cancel/index.ts";
import { exact, positive, validRegistration, validSite, type Site } from "../../platform/common.ts";
import { identifier, requestNumber } from "../../platform/draft/index.ts";
import { REPORT_PREFIX } from "../../platform/inbox/index.ts";
import type { Lookup } from "../../platform/status/index.ts";

// Pinned by the tab from the original record or one owner-selected registration.
// Only the request number goes on the wire. Pin the authenticated session, epoch and demo space.
export type CancelScope = {
  caseId: string; account: string; session: string; epoch: number; space: number; site: Site;
  registration: string; protectionRequestId: string; protectionReceiptId: string; cancelRequestId?: string;
};
export type CancelRead = { scope: CancelScope; purpose: "PROTECT" | "CANCEL"; readOnly: boolean };

// Trusted owner/window metadata, separate from the public JSON. Version is the
// current registration generation, never a material edition or receipt revision.
export type CancelViewer = Pick<CancelScope, "caseId" | "account" | "session" | "epoch" | "space" | "site" | "registration"> & {
  role: "VIEWER"; owner: string; version?: number;
};
export type CancelContext = {
  receipt: Extract<Lookup, { enabled: boolean }>;
  version: number;
  pending: boolean;
};

function reference(id: unknown) {
  return requestNumber(id) && !id.startsWith(REPORT_PREFIX);
}

export function validCancelScope(scope: unknown): scope is CancelScope {
  if (!isPlainRecord(scope) || !identifier(scope.caseId) || !identifier(scope.account) ||
      !identifier(scope.session) || !positive(scope.epoch) || !positive(scope.space) || !validSite(scope.site) ||
      !validRegistration(scope.registration) || !reference(scope.protectionRequestId) ||
      !requestNumber(scope.protectionReceiptId)) return false;
  const id = scope.cancelRequestId;
  return id === undefined || (reference(id) && id !== scope.registration &&
    id !== scope.protectionRequestId && id !== scope.protectionReceiptId);
}

export function matchesCancelRead(read: unknown, id: unknown): read is CancelRead {
  if (!isPlainRecord(read) || !validCancelScope(read.scope) || typeof read.readOnly !== "boolean" ||
      !requestNumber(id)) return false;
  return read.purpose === "CANCEL" ? id === read.scope.cancelRequestId :
    read.purpose === "PROTECT" && id === read.scope.protectionRequestId;
}

export function matchesViewer(scope: CancelScope, live: unknown): live is CancelViewer {
  return validCancelScope(scope) && isPlainRecord(live) && live.role === "VIEWER" &&
    live.owner === scope.account && live.account === scope.account && live.session === scope.session &&
    live.site === scope.site && live.caseId === scope.caseId && live.space === scope.space && live.epoch === scope.epoch &&
    live.registration === scope.registration;
}

function data(value: unknown): value is Record<string, unknown> {
  return isPlainRecord(value) && Reflect.ownKeys(value).every(key => {
    const d = Object.getOwnPropertyDescriptor(value, key);
    return typeof key === "string" && d?.enumerable && Object.hasOwn(d, "value");
  });
}

// Inactive and pending are valid observations, but cannot authorize another cancellation.
export function isCancelContext(raw: unknown, scope: CancelScope, live: unknown): raw is CancelContext {
  try {
    if (!matchesViewer(scope, live) || !data(raw) || !exact(raw, ["receipt", "version", "pending"]) ||
        !positive(raw.version) || raw.version !== live.version || typeof raw.pending !== "boolean") return false;
    const r = raw.receipt;
    return data(r) && typeof r.enabled === "boolean" && r.receiptId === scope.protectionReceiptId &&
      matchesReceipt(r, scope.site, scope.registration, scope.protectionRequestId, r.enabled);
  } catch { return false; }
}

export function isLookupFailure(raw: unknown): raw is { code: "NOT_FOUND" | "LOOKUP_FAILED" } {
  return data(raw) && exact(raw, ["code"]) && (raw.code === "NOT_FOUND" || raw.code === "LOOKUP_FAILED");
}

// QC only. P10 verifies the sealed number against its ledger. The viewer
// generation is checked independently of the receipt-free four-field response.
export function isCancelReply(raw: unknown, scope: CancelScope, live: unknown): raw is Lookup {
  try {
    if (!matchesViewer(scope, live) || !scope.cancelRequestId || !data(raw)) return false;
    if (isLookupFailure(raw)) return true;
    if (raw.site !== scope.site || raw.requestId !== scope.cancelRequestId) return false;
    if (raw.code === "AWAITING_CLOSE")
      return exact(raw, ["site", "requestId", "code", "expiresAt"]) && positive(raw.expiresAt);
    if (raw.code === "CANCEL_NOT_PROCESSED_FINAL")
      return exact(raw, ["site", "requestId", "registration", "code"]) &&
        raw.registration === scope.registration;
    if (raw.code === "RESOLVED")
      return confirmCancellation(scope.site, scope.registration, scope.cancelRequestId, raw).state === "CLOSED";
    return (raw.code === "DECLINED" || raw.code === "PENDING") &&
      exact(raw, ["site", "requestId", "receiptId", "revision", "code"]) &&
      requestNumber(raw.receiptId) && positive(raw.revision);
  } catch { return false; }
}
