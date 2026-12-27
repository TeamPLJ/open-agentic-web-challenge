import { serviceAt, validSite } from "../../platform/common.ts";
import { pageRequest, pageTool, type PageRequest } from "../../platform/public-page.ts";

export type ReadInput = {
  /** Never populated by a model. This object is read again at the R08 send boundary. */
  page?: { grant: string; scope: "LIST"; original: PageRequest; current: () => boolean };
  restored: boolean;
  action: string;
  args: Record<string, unknown>;
  remaining: number;
  site: string;
  caseId: string;
  // Optional: the current login account and session. Checked against the grant when the grant carries them.
  account?: string;
  session?: string;
  grantRecord: {
    caseId: string;
    sites: string[];
    grant: string;
    purposes: string[];
    active: boolean;
    requestIds: string[];
    account?: string;
    session?: string;
  } | null;
  manifest: boolean;
  discovery: boolean;
  execute: boolean;
  bound: boolean;
  active: boolean;
  ready: boolean;
};

export type ReadDeps = {
  callRemote: (action: string, args: Record<string, unknown>) => Promise<unknown>;
  // Persistence hook. The success path must never call it.
  save?: (value: unknown) => void;
};

export type ReadAllowed = { args: Record<string, unknown>; remaining: number; calls: 1 };
export type ReadStopped = { state: "STOP"; calls: 0 };

// Public lookup actions and the purpose code each one needs (D05 consent item).
const PUBLIC_ACTIONS: Record<string, { purpose: string; allowedArgs: string[] }> = {
  lookup_profile: { purpose: "ACCOUNT", allowedArgs: ["alias"] },
  get_post_public: { purpose: "PUBLIC", allowedArgs: ["service", "postId"] },
  [pageTool]: { purpose: "PUBLIC", allowedArgs: ["cursor", "limit"] },
  match_past: { purpose: "FACE_PAST", allowedArgs: ["ref"] },
};

const ALIAS_PATTERN = /^[A-Za-z0-9._]{1,30}$/;
const POST_ID_PATTERN = /^(0|[1-9][0-9]{0,17})$/;

function sameKeys(args: Record<string, unknown>, allowed: string[]): boolean {
  const keys = Object.keys(args);
  return keys.length === allowed.length && allowed.every((key) => keys.includes(key));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// Fail-closed shape check for the public lookup path: a missing or wrong-typed field is refused, never thrown on.
function hasReadShape(input: ReadInput): boolean {
  const fields = input as unknown as Record<string, unknown>;
  if (!isRecord(fields)) return false;
  if (typeof fields.restored !== "boolean") return false;
  if (typeof fields.action !== "string" || typeof fields.site !== "string" || typeof fields.caseId !== "string") {
    return false;
  }
  if (!isRecord(fields.args) || typeof fields.remaining !== "number") return false;
  for (const flag of ["manifest", "discovery", "execute", "bound", "active", "ready"]) {
    if (typeof fields[flag] !== "boolean") return false;
  }
  const grant = fields.grantRecord;
  if (grant === null) return true;
  if (!isRecord(grant)) return false;
  return (
    typeof grant.caseId === "string" &&
    typeof grant.grant === "string" &&
    typeof grant.active === "boolean" &&
    Array.isArray(grant.sites) &&
    Array.isArray(grant.purposes) &&
    Array.isArray(grant.requestIds)
  );
}

// Pre-send check: every condition must hold before one remote call may be made.
// Anything not explicitly allowed here is refused (fail closed).
export function checkBeforeSend(input: ReadInput): boolean {
  if (!hasReadShape(input) || input.restored || !validSite(input.site)) return false;
  const grant = input.grantRecord;
  if (grant === null || !grant.active) return false;
  if (input.active !== true || input.active !== grant.active) return false;
  if (!input.discovery || !input.manifest || !input.execute || !input.bound || !input.ready) return false;
  if (input.caseId !== grant.caseId) return false;
  if (grant.account !== undefined && input.account !== grant.account) return false;
  if (grant.session !== undefined && input.session !== grant.session) return false;
  if (!grant.sites.includes(input.site)) return false;

  if (!Object.hasOwn(PUBLIC_ACTIONS, input.action)) return false;
  const rule = PUBLIC_ACTIONS[input.action]!;
  if (grant.purposes.includes("STATUS") || !grant.purposes.includes(rule.purpose)) return false;
  if (!sameKeys(input.args, rule.allowedArgs)) return false;

  if (input.action === pageTool) {
    const { page, args } = input;
    if (!page || page.scope !== "LIST" || page.grant !== grant.grant || !pageRequest(args) ||
        !pageRequest(page.original) || page.original.cursor !== args.cursor || page.original.limit !== args.limit ||
        typeof page.current !== "function" || page.current() !== true) return false;
  } else if (input.action === "lookup_profile") {
    if (typeof input.args.alias !== "string" || !ALIAS_PATTERN.test(input.args.alias)) return false;
  } else if (input.action === "match_past") {
    if (typeof input.args.ref !== "string" || input.args.ref.length === 0) return false;
  } else {
    const service = input.args.service;
    const postId = input.args.postId;
    if (!serviceAt(input.site, service)) return false;
    if (typeof postId !== "string" || !POST_ID_PATTERN.test(postId)) return false;
  }

  return Number.isSafeInteger(input.remaining) && input.remaining >= 1;
}

// Tab-level quota for public lookups. Held in tab memory only; never saved.
// `attempts` lists the grants spent from; `requests` holds each request already processed.
export type ReadTab = { remaining: number; attempts: string[]; requests: Set<string> };
export type ReadHeld = { state: "HOLD"; calls: 0 };
export type ReadFailed = { state: "FAILED"; args: Record<string, unknown>; remaining: number; calls: 1 };
export type QuotedResult = ReadAllowed | ReadStopped | ReadHeld | ReadFailed;

export function createReadTab(remaining: number): ReadTab {
  return { remaining, attempts: [], requests: new Set() };
}

export type ReadAttempt = { requestId: string; attemptId: string };

// The executor supplies the identity from its own tab, never from a model or wire argument.
// Standalone callers without request handles keep their original argument-based replay guard.
export function spendOne(tab: ReadTab, input: ReadInput, attempt?: ReadAttempt): "spent" | "held" | "duplicate" {
  if (!Number.isSafeInteger(tab.remaining) || tab.remaining < 1) return "held";
  const grant = input.grantRecord!.grant;
  const args = Object.keys(input.args).sort().map((key) => [key, input.args[key]]);
  const request = attempt ? JSON.stringify([grant, attempt.requestId, attempt.attemptId])
    : JSON.stringify([grant, input.site, input.action, args]);
  if (tab.requests.has(request)) return "duplicate";
  tab.remaining -= 1;
  tab.requests.add(request);
  if (!tab.attempts.includes(grant)) tab.attempts.push(grant);
  return "spent";
}

// The one entry for a public lookup without withdrawal handling. Permission checks run first, then the tab's latest remaining decides hold vs send.
export async function runQuotedRead(input: ReadInput, tab: ReadTab, deps: ReadDeps): Promise<QuotedResult> {
  // Permission checks run with a placeholder remaining of 1; the real remaining is judged from the tab below.
  if (!checkBeforeSend({ ...input, remaining: 1 })) return { state: "STOP", calls: 0 };

  const outcome = spendOne(tab, input);
  if (outcome === "held") return { state: "HOLD", calls: 0 };
  if (outcome === "duplicate") return { state: "STOP", calls: 0 };

  try {
    await deps.callRemote(input.action, input.args);
  } catch {
    // Failed or cancelled sends keep the spend: no refund.
    return { state: "FAILED", args: input.args, remaining: tab.remaining, calls: 1 };
  }
  return { args: input.args, remaining: tab.remaining, calls: 1 };
}
