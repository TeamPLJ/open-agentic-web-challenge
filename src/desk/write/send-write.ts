/**
 * The R09 write entry point. It sends at most one report, and only when the
 * approved binding and body match the tab's original as re-read just before sending.
 *
 * Everything outside this module is injected through `ports`: reading the tab,
 * the atomic reservation (quota, approval, attempt record), and the tool call.
 */

export type Binding = {
  reason: string;
  caseId: string;
  site: string;
  account: string;
  origin: string;
  session: string;
  grant: string;
  purpose: string;
  action: string;
  target: string;
  version: number;
  answerVersion: number;
};

export type ReportBody = {
  postId: string;
  formId: string;
  category: string;
  requestId: string;
};

/** The cancel body names one registration (`ref`) and a new request number. */
export type CancelBody = {
  kind: string;
  ref: string;
  requestId: string;
};

export type WriteBody = ReportBody | CancelBody;

export type Approval = {
  once: boolean;
  binding: Binding;
  body: WriteBody;
};

export type GrantRecord = {
  caseId: string;
  sites: string[];
  grant: string;
  purposes: string[];
  active: boolean;
  requestIds: unknown[];
  /** Registrations this grant may cancel, one by one. Missing means no cancel scope. */
  cancelRefs?: string[];
};

export type WriteInput = {
  restored: boolean;
  grantRecord: GrantRecord | null;
  postVersion: number;
  approval: Approval;
  body: WriteBody;
  active: boolean;
  current: Binding;
  attempted: boolean;
  unresolved: unknown[];
  remaining: number;
};

/** What the tab's original says at the moment of sending. */
export type TabOriginal = {
  restored: boolean;
  grantRecord: GrantRecord | null;
  postVersion: number;
  current: Binding;
  unresolved: unknown[];
  remaining: number;
};

export type Attempt = {
  caseId: string;
  site: string;
  account: string;
  purpose: string;
  target: string;
  requestId: string;
};

export type Reservation = {
  attempt: Attempt;
  approval: Approval;
};

export type SendOutcome = {
  receiptId?: unknown;
};

export type WritePorts = {
  /** Re-reads the current tab's original. Called once, right before sending. */
  readTab(): TabOriginal;
  /**
   * Atomically takes one unit of quota, consumes the approval and saves the attempt.
   * Returns the quota left after the take, or null if any part failed.
   */
  reserve(reservation: Reservation): { remaining: number } | null;
  /** Makes the one tool call. A throw or a missing receipt leaves the result unresolved. */
  send(args: WriteBody): Promise<SendOutcome>;
};

export type WriteResult =
  | { state: "STOP"; attempted: boolean; calls: 0 }
  | {
      state: "SENT" | "UNRESOLVED";
      args: WriteBody;
      site: string;
      requestId: string;
      attempt: Attempt;
      attempted: true;
      remaining: number;
      calls: 1;
    };

const BINDING_KEYS = [
  "reason",
  "caseId",
  "site",
  "account",
  "origin",
  "session",
  "grant",
  "purpose",
  "action",
  "target",
  "version",
  "answerVersion",
] as const satisfies readonly (keyof Binding)[];

const REPORT_KEYS = ["postId", "formId", "category", "requestId"] as const satisfies readonly (keyof ReportBody)[];
const CANCEL_KEYS = ["kind", "ref", "requestId"] as const satisfies readonly (keyof CancelBody)[];

function isReportBody(body: WriteBody): body is ReportBody {
  return "postId" in body;
}

function isCancelBody(body: WriteBody): body is CancelBody {
  return "ref" in body && !("postId" in body);
}

/** Per purpose: the action name, the body shape it must have, and the body keys it compares. */
const PURPOSE_RULES = new Map<string, { action: string; keys: readonly string[]; is: (body: WriteBody) => boolean }>([
  ["REPORT", { action: "report", keys: REPORT_KEYS, is: isReportBody }],
  ["CANCEL", { action: "cancel", keys: CANCEL_KEYS, is: isCancelBody }],
]);

/** Which kind of post each form belongs to, and which sites accept each kind. */
const FORM_KIND: Record<string, string> = { F1: "PROFILE", F2: "PROFILE", I1: "PHOTO", I2: "PHOTO", Y1: "VIDEO" };
const KINDS_BY_SITE: Record<string, string[]> = { SOCIAL: ["PROFILE", "PHOTO"], VIDEO: ["VIDEO"] };

/**
 * The origin each site serves from. The examples use virtual hosts; at deploy time the
 * full HTTPS origin is compared here instead.
 */
const ORIGIN_BY_SITE: Record<string, string> = { SOCIAL: "social.example", VIDEO: "video.example" };

function stop(input: WriteInput): WriteResult {
  return { state: "STOP", attempted: input.attempted, calls: 0 };
}

/** True when every binding key matches the tab's current state and the body matches the approved body. */
function bindingMatches(approval: Approval, body: WriteBody, current: Binding, keys: readonly string[]): boolean {
  for (const key of BINDING_KEYS) {
    if (approval.binding[key] !== current[key]) return false;
  }
  const approved = approval.body as unknown as Record<string, unknown>;
  const sent = body as unknown as Record<string, unknown>;
  for (const key of keys) {
    if (approved[key] !== sent[key]) return false;
  }
  return true;
}

/** Copies only the fields the purpose allows, so the send carries nothing else. */
function copyBody(keys: readonly string[], source: WriteBody): WriteBody {
  const out: Record<string, unknown> = {};
  const from = source as unknown as Record<string, unknown>;
  for (const key of keys) out[key] = from[key];
  return out as unknown as WriteBody;
}

/** The five fields that define the scope of an unresolved attempt. */
const SCOPE_KEYS = ["caseId", "site", "account", "purpose", "target"] as const satisfies readonly (keyof Binding)[];

/**
 * True when an unresolved record blocks this send: its scope is incomplete (so it cannot be
 * known whether it applies), or every scope field matches the approved binding.
 * Records on another target or purpose do not block.
 */
function unresolvedBlocks(unresolved: unknown[], binding: Binding): boolean {
  for (const record of unresolved) {
    if (typeof record !== "object" || record === null) return true;
    const scope = record as Record<string, unknown>;
    if (SCOPE_KEYS.some((key) => typeof scope[key] !== "string" || scope[key].trim() === "")) return true;
    if (SCOPE_KEYS.every((key) => scope[key] === binding[key])) return true;
  }
  return false;
}

/** Every rule that must hold before the one tool call. Any failure is a STOP with no call. */
function mayReport(input: WriteInput, tab: TabOriginal): boolean {
  const { approval, body } = input;
  const { binding } = approval;

  if (tab.restored !== false) return false;
  if (input.attempted !== false) return false;
  if (approval.once !== true) return false;

  // The purpose picks the action and the body shape. The approved and sent bodies must both have it.
  const rule = PURPOSE_RULES.get(binding.purpose);
  if (rule === undefined || binding.action !== rule.action) return false;
  if (!rule.is(approval.body) || !rule.is(body)) return false;
  if (!bindingMatches(approval, body, tab.current, rule.keys)) return false;

  // The approval must name a session and the origin of the target site.
  if (binding.session.trim() === "") return false;
  if (ORIGIN_BY_SITE[binding.site] !== binding.origin) return false;

  // No unresolved attempt on the same case, account, site, purpose and target, and no record with an incomplete scope.
  if (unresolvedBlocks(tab.unresolved, binding)) return false;

  if (isReportBody(body)) {
    // The post number must be the one the approved target names.
    if (binding.target !== `${binding.site}/${body.postId}`) return false;
    if (body.requestId.trim() === "") return false;

    // Form must belong to the target site, and the reason must match the issued category.
    const kind = FORM_KIND[body.formId];
    if (kind === undefined || !(KINDS_BY_SITE[binding.site]?.includes(kind) ?? false)) return false;
    if (body.category !== binding.reason) return false;
  } else {
    // The registration must be the one the approved target names.
    if (binding.target !== `${binding.site}/${body.ref}`) return false;
    if (body.requestId.trim() === "") return false;
  }

  // The grant must be active in the tab's original and match the binding.
  const grant = tab.grantRecord;
  if (grant === null || grant === undefined) return false;
  if (grant.active !== true || input.active !== grant.active) return false;
  if (grant.caseId !== binding.caseId || grant.grant !== binding.grant) return false;
  if (!grant.sites.includes(binding.site) || !grant.purposes.includes(binding.purpose)) return false;

  // A cancel is allowed only for registrations this grant names, one at a time.
  if (isCancelBody(body) && !(grant.cancelRefs?.includes(body.ref) ?? false)) return false;

  // The post version must agree across the approval, the tab, and the post itself.
  if (binding.version !== tab.postVersion) return false;
  if (binding.answerVersion !== tab.current.answerVersion) return false;

  if (!(tab.remaining > 0)) return false;
  return true;
}

/** Only a non-empty receipt number is a confirmed result. Everything else is unresolved. */
function isReceipted(outcome: SendOutcome | undefined): boolean {
  return typeof outcome?.receiptId === "string" && outcome.receiptId.trim() !== "";
}

/**
 * The R09 write seam for a single report. Reads the tab once, runs every check,
 * reserves quota, approval and the attempt together, and only then makes one call.
 * The input's `remaining`, `current`, and `active` are checked against the tab's
 * original; the tab's values win.
 */
export async function sendWrite(input: WriteInput, ports: WritePorts): Promise<WriteResult> {
  const tab = ports.readTab();
  if (!mayReport(input, tab)) return stop(input);

  const { binding } = input.approval;
  const keys = PURPOSE_RULES.get(binding.purpose)?.keys ?? [];
  const body = copyBody(keys, input.body);
  const attempt: Attempt = {
    caseId: binding.caseId,
    site: binding.site,
    account: binding.account,
    purpose: binding.purpose,
    target: binding.target,
    requestId: body.requestId,
  };

  // The attempt is saved before the call, with quota and approval in the same unit.
  const reserved = ports.reserve({ attempt, approval: input.approval });
  if (reserved === null) return stop(input);

  let outcome: SendOutcome | undefined;
  try {
    outcome = await ports.send({ ...body } as WriteBody);
  } catch {
    outcome = undefined;
  }

  return {
    state: isReceipted(outcome) ? "SENT" : "UNRESOLVED",
    args: body,
    site: binding.site,
    requestId: body.requestId,
    attempt,
    attempted: true,
    remaining: reserved.remaining,
    calls: 1,
  };
}
