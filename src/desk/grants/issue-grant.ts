import { requestNumber } from "../../platform/draft/index.ts";
import type { SessionScope as IssuedScope } from "../../runtime/recover/types.ts";
import { autoLookupAllowed, type SessionScope } from "./session-scope.ts";

/** The seven consent items. "lookup" is one item that allows two purposes. */
export type Consents = {
  lookup: boolean;
  report: boolean;
  fingerprint: boolean;
  pastFace: boolean;
  protect: boolean;
  notice: boolean;
  statusCheck: boolean;
};

export type Purpose = "ACCOUNT" | "PUBLIC" | "REPORT" | "STATUS" | "HASH" | "FACE_PAST" | "PROTECT" | "NOTICE";

export type IssueInput = {
  caseId: string;
  sites: string[];
  grant: string;
  purposes: Purpose[];
  consents?: Partial<Consents>;
  requestIds?: unknown[];
  /**
   * Same-tab auto-check window. Absent or null means no auto-check was granted. A later issuance
   * passes the tab's copy, which also names the request it was consented for and `enabled`.
   */
  sessionScope?: (SessionScope & Partial<Pick<IssuedScope, "caseId" | "site" | "requestId" | "enabled">>) | null;
  sameTab?: boolean;
  session?: string;
  /** The current account. An auto-check made for a different account is refused. */
  account?: string;
  now?: number;
  /** Output only. Any value sent here is ignored and recomputed. */
  active?: unknown;
  /** Grant numbers already discarded in this tab. A listed number is never issued again. */
  revoked?: string[];
};

export type Grant = {
  caseId: string;
  sites: string[];
  grant: string;
  purposes: Purpose[];
  active: boolean;
  requestIds: string[];
  /** The account and session the grant was issued in. Reads are matched against them (R08). */
  account?: string;
  session?: string;
  /**
   * On an auto-check STATUS grant only: the window verified at this issuance, bound to its one
   * site and request number. R08 and R11 compare it with the tab's copy before each lookup.
   */
  sessionScope?: IssuedScope;
};

const PURPOSES_BY_CONSENT: Record<keyof Consents, Purpose[]> = {
  lookup: ["ACCOUNT", "PUBLIC"],
  report: ["REPORT"],
  fingerprint: ["HASH"],
  pastFace: ["FACE_PAST"],
  protect: ["PROTECT"],
  notice: ["NOTICE"],
  statusCheck: ["STATUS"],
};

/** A fresh rejected result each time, so callers never share arrays between rejections. */
function rejected(): Grant {
  return { caseId: "", sites: [], grant: "", purposes: [], active: false, requestIds: [] };
}

/** The purposes the victim has consented to, with "lookup" expanded to both of its purposes. */
function consentedPurposes(consents: Partial<Consents> | undefined): Set<Purpose> {
  const allowed = new Set<Purpose>();
  for (const item of Object.keys(PURPOSES_BY_CONSENT) as (keyof Consents)[]) {
    if (consents?.[item] === true) {
      for (const purpose of PURPOSES_BY_CONSENT[item]) allowed.add(purpose);
    }
  }
  return allowed;
}

/**
 * The D05 issuance seam. Pure: it reads and writes nothing and makes no
 * external call. The result is always recomputed; any `active` in the input is ignored.
 */
export function issueGrant(input: IssueInput): Grant {
  if (typeof input.grant !== "string" || !input.grant || input.grant.trim() !== input.grant) return rejected();
  if (typeof input.caseId !== "string" || input.caseId.trim() === "") return rejected();
  if (!Array.isArray(input.sites) || input.sites.length === 0) return rejected();
  if (input.revoked?.includes(input.grant)) return rejected();

  const allowed = consentedPurposes(input.consents);
  const purposes = input.purposes.filter((purpose) => allowed.has(purpose));
  if (purposes.length === 0) return rejected();

  const requestIds = requestIdsFor(input, purposes);
  if (requestIds === null) return rejected();

  if (input.sessionScope != null) {
    const { sessionScope, now, sameTab, session, account } = input;
    if (
      now === undefined ||
      !autoLookupAllowed(sessionScope, now, sameTab === true, session ?? "", account ?? "") ||
      // R11 and R08 refuse a window with no gap between lookups.
      !(sessionScope.interval > 0) ||
      !isForThisRequest(input, requestIds)
    ) {
      return rejected();
    }
  }

  const issued = issuedScope(input, requestIds);

  return {
    caseId: input.caseId,
    sites: [...input.sites],
    grant: input.grant,
    purposes,
    active: true,
    requestIds,
    ...(input.account !== undefined && { account: input.account }),
    ...(input.session !== undefined && { session: input.session }),
    ...(issued !== undefined && { sessionScope: issued }),
  };
}

/**
 * A window that already says what it was consented for is never moved to another case, site or
 * request, and one that was turned off is not turned on again.
 */
function isForThisRequest(input: IssueInput, requestIds: string[]): boolean {
  const { caseId, site, requestId, enabled } = input.sessionScope ?? {};
  if (enabled !== undefined && enabled !== true) return false;
  if (caseId !== undefined && caseId !== input.caseId) return false;
  if (site !== undefined && site !== input.sites[0]) return false;
  return requestId === undefined || requestId === requestIds[0];
}

/**
 * The auto-check window of a STATUS grant, or nothing for any other grant. Call it only after
 * the window passed `autoLookupAllowed`. Each field is copied by name, so nothing else the
 * input's window carries is bound to the grant.
 */
function issuedScope(input: IssueInput, requestIds: string[]): IssuedScope | undefined {
  const scope = input.sessionScope;
  const [requestId] = requestIds;
  if (scope == null || requestId === undefined) return undefined;
  const { session, account, remaining, nextAt, expires, interval } = scope;
  // `requestIdsFor` allows a request number with exactly one site.
  const [site] = input.sites as [string];
  return { caseId: input.caseId, session, account, site, requestId, remaining, nextAt, expires, enabled: true, interval };
}

/**
 * After consent filtering, STATUS must stand alone with exactly one non-blank request id
 * and exactly one original site. Any other grant must carry no request ids.
 * Returns null when the grant must be rejected.
 */
function requestIdsFor(input: IssueInput, purposes: Purpose[]): string[] | null {
  const ids = input.requestIds ?? [];
  if (!Array.isArray(ids)) return null;

  if (!purposes.includes("STATUS")) {
    return ids.length === 0 ? [] : null;
  }

  if (purposes.length !== 1 || input.sites.length !== 1 || ids.length !== 1) return null;
  const [id] = ids;
  if (!requestNumber(id)) return null;
  return [id];
}
