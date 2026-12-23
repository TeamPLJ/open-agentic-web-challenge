import { authorizesCancel, type CancelAuthority } from "../approval/approve-draft.ts";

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

/** A fingerprint submission: only the fingerprint value's reference and the request number are sent. */
export type HashBody = {
  kind: "HASH";
  ref: string;
  requestId: string;
};

/** A cancel of one registration: its reference and a new request number, never anything else. */
export type CancelBody = {
  kind: "CANCEL";
  ref: string;
  requestId: string;
};

/** A future-protection request: only the protection material's reference and the request number are sent. */
export type ProtectBody = {
  kind: "PROTECT";
  ref: string;
  requestId: string;
};

export type WriteBody = ReportBody | HashBody | CancelBody | ProtectBody;

/** The issued fingerprint or protection material the tab holds. `expiresAt` is an ISO time. */
export type Material = {
  ref: string;
  caseId: string;
  account: string;
  site: string;
  purpose: string;
  version: number;
  reason: string;
  expiresAt: string;
};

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
  /** The issued material record. HASH and PROTECT stop without it. */
  material?: Material | null;
  /** The ISO time the tab's original was read, used to check the material's expiry. */
  checkedAt?: string;
};

/** What the tab's original says at the moment of sending. */
export type TabOriginal = {
  restored: boolean;
  grantRecord: GrantRecord | null;
  postVersion: number;
  current: Binding;
  unresolved: unknown[];
  remaining: number;
  material?: Material | null;
  checkedAt?: string;
  /** Read for CANCEL only, in place of the grant record. */
  cancelAuthority?: CancelAuthority | null;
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
  rejectCode?: unknown;
};

/** The router's RESET signal: a provider, model, or key change on the connection. */
export type ResetSignal = {
  /** True once a RESET has been seen. */
  fired(): boolean;
  /** Resolves when a RESET arrives, including during a send. */
  once: Promise<void>;
};

export type WritePorts = {
  /** The router's RESET signal, checked before reserving and raced against the send. Absent means it never fires. */
  reset?: ResetSignal;
  /** Invalidates unused approvals and grants of the previous connection. */
  invalidate?(): void;
  /** Tries to cancel an in-flight call. Its result does not change the returned state. */
  cancel?(requestId: string): Promise<void>;
  /** Re-reads the current tab's original. Called once, right before sending. */
  readTab(): TabOriginal;
  /**
   * Atomically takes one unit of quota, consumes the approval and saves the attempt.
   * Returns the quota left after the take, or null if any part failed.
   */
  reserve(reservation: Reservation): { remaining: number } | null;
  /** Makes the one tool call. A throw or a missing receipt leaves the result unresolved. */
  send(args: WriteBody): Promise<SendOutcome>;
  /** Rejection codes the target site documents as final. Any other code stays unresolved. */
  documentedRejectCodes?: readonly string[];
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
      /** Present only when the site answered with a documented rejection code and no receipt. */
      rejectCode?: string;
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

const BODY_KEYS = ["postId", "formId", "category", "requestId"] as const satisfies readonly (keyof ReportBody)[];
const HASH_BODY_KEYS = ["kind", "ref", "requestId"] as const satisfies readonly (keyof HashBody)[];
const CANCEL_BODY_KEYS = ["kind", "ref", "requestId"] as const satisfies readonly (keyof CancelBody)[];
const PROTECT_BODY_KEYS = ["kind", "ref", "requestId"] as const satisfies readonly (keyof ProtectBody)[];

/** Which sites accept a protection for each reason: a synthetic one goes to both, an impersonation one to social only. */
const PROTECT_SITES_BY_REASON: Record<string, string[]> = { SYNTHETIC: ["SOCIAL", "VIDEO"], IMPERSONATION: ["SOCIAL"] };

/** Which kind of post each form belongs to, and which sites accept each kind. */
const FORM_KIND: Record<string, string> = { F1: "PROFILE", F2: "PROFILE", I1: "PHOTO", I2: "PHOTO", Y1: "VIDEO" };
const KINDS_BY_SITE: Record<string, string[]> = { SOCIAL: ["PROFILE", "PHOTO"], VIDEO: ["VIDEO"] };

/** Fingerprint submissions go only to the social site. */
const HASH_SITES = ["SOCIAL"];

function isHash(body: WriteBody): body is HashBody {
  return "kind" in body && body.kind === "HASH";
}

function isCancel(body: WriteBody): body is CancelBody {
  return "kind" in body && body.kind === "CANCEL";
}

function isProtect(body: WriteBody): body is ProtectBody {
  return "kind" in body && body.kind === "PROTECT";
}

/** The write kind of a body: its literal kind, or REPORT for a body without one. */
function kindOf(body: WriteBody): "REPORT" | "HASH" | "CANCEL" | "PROTECT" {
  if (isHash(body)) return "HASH";
  if (isCancel(body)) return "CANCEL";
  if (isProtect(body)) return "PROTECT";
  return "REPORT";
}

/** True when the material has an expiry that is still after the time the tab was read. */
function materialValid(material: Material, checkedAt: string | undefined): boolean {
  const expires = Date.parse(material.expiresAt);
  const now = Date.parse(checkedAt ?? "");
  return Number.isFinite(expires) && Number.isFinite(now) && now < expires;
}

/**
 * The origin each site serves from. The examples use virtual hosts; at deploy time the
 * full HTTPS origin is compared here instead.
 */
const ORIGIN_BY_SITE: Record<string, string> = { SOCIAL: "social.example", VIDEO: "video.example" };

function stop(input: WriteInput): WriteResult {
  return { state: "STOP", attempted: input.attempted, calls: 0 };
}

/** The fields that make up a body of the given kind. */
function bodyKeysOf(kind: "REPORT" | "HASH" | "CANCEL" | "PROTECT"): readonly string[] {
  return kind === "HASH" ? HASH_BODY_KEYS : kind === "CANCEL" ? CANCEL_BODY_KEYS : kind === "PROTECT" ? PROTECT_BODY_KEYS : BODY_KEYS;
}

/**
 * True when the grant's record already holds this request number with a different body, or holds it
 * as a bare number whose body cannot be shown to match. The same body is not a reuse.
 */
function requestIdReused(recorded: unknown[], body: WriteBody): boolean {
  const keys = bodyKeysOf(kindOf(body));
  const sent = body as unknown as Record<string, unknown>;
  for (const entry of recorded) {
    if (typeof entry !== "object" || entry === null) {
      if (entry === body.requestId) return true;
      continue;
    }
    const record = entry as Record<string, unknown>;
    if (record.requestId !== body.requestId) continue;
    const written = record.body;
    if (typeof written !== "object" || written === null) return true;
    const writtenBody = written as Record<string, unknown>;
    if (keys.some((key) => writtenBody[key] !== sent[key])) return true;
  }
  return false;
}

/** True when every binding key matches the tab's current state and the body matches the approved body. */
function bindingMatches(approval: Approval, body: WriteBody, current: Binding): boolean {
  for (const key of BINDING_KEYS) {
    if (approval.binding[key] !== current[key]) return false;
  }
  if (kindOf(approval.body) !== kindOf(body)) return false;
  const kind = kindOf(body);
  const keys: readonly string[] =
    kind === "HASH" ? HASH_BODY_KEYS : kind === "CANCEL" ? CANCEL_BODY_KEYS : kind === "PROTECT" ? PROTECT_BODY_KEYS : BODY_KEYS;
  const approved = approval.body as unknown as Record<string, unknown>;
  const sent = body as unknown as Record<string, unknown>;
  for (const key of keys) {
    if (approved[key] !== sent[key]) return false;
  }
  return true;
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
  const kind = kindOf(body);

  // A restored tab is read-only: both the input and the tab's original must say it is not restored.
  if (input.restored !== false || tab.restored !== false) return false;
  if (input.attempted !== false) return false;
  if (approval.once !== true) return false;
  const purpose = kind === "HASH" ? "HASH" : kind === "CANCEL" ? "CANCEL" : kind === "PROTECT" ? "PROTECT" : "REPORT";
  const action = kind === "HASH" ? "submit_hash" : kind === "CANCEL" ? "cancel" : kind === "PROTECT" ? "protect" : "report";
  if (binding.purpose !== purpose || binding.action !== action) return false;
  if (!bindingMatches(approval, body, tab.current)) return false;

  // The approval must name a session and the origin of the target site.
  if (binding.session.trim() === "") return false;
  if (ORIGIN_BY_SITE[binding.site] !== binding.origin) return false;

  // No unresolved attempt on the same case, account, site, purpose and target, and no record with an incomplete scope.
  if (unresolvedBlocks(tab.unresolved, binding)) return false;
  if (body.requestId.trim() === "") return false;

  if (isHash(body)) {
    // The fingerprint's reference must be the one the approved target names, on a social site only.
    if (!HASH_SITES.includes(binding.site)) return false;
    if (body.ref.trim() === "" || binding.target !== body.ref) return false;
    // The issued fingerprint material must be the one the approval names: same number, version, case, account, site, purpose and reason, and not expired.
    // Without the tab's original record there is nothing to compare the approval with, so it stops.
    const material = tab.material;
    if (material === null || material === undefined) return false;
    if (material.ref !== body.ref || material.version !== binding.version) return false;
    if (material.caseId !== binding.caseId || material.account !== binding.account) return false;
    if (material.site !== binding.site || material.purpose !== "HASH" || material.reason !== binding.reason) return false;
    if (!materialValid(material, tab.checkedAt)) return false;
  } else if (isCancel(body)) {
    // The registration must be the one the approved target names.
    if (body.ref.trim() === "" || binding.target !== body.ref) return false;
  } else if (isProtect(body)) {
    // The approved target must be the protection material, and the material must be the one issued for this approval.
    if (body.ref.trim() === "" || binding.target !== body.ref) return false;
    const material = tab.material;
    if (material === null || material === undefined) return false;
    if (material.ref !== body.ref || material.version !== binding.version) return false;
    if (material.caseId !== binding.caseId || material.account !== binding.account) return false;
    if (material.site !== binding.site || material.purpose !== "PROTECT" || material.reason !== binding.reason) return false;
    // A synthetic protection goes to both sites; an impersonation protection goes to social only.
    const sites = PROTECT_SITES_BY_REASON[binding.reason];
    if (sites === undefined || !sites.includes(binding.site)) return false;
    // An expired material, or one whose expiry cannot be read, is not sent.
    if (!materialValid(material, tab.checkedAt)) return false;
  } else {
    // The post number must be the one the approved target names.
    if (binding.target !== `${binding.site}/${body.postId}`) return false;

    // Form must belong to the target site, and the reason must match the issued category.
    const formKind = FORM_KIND[body.formId];
    if (formKind === undefined || !(KINDS_BY_SITE[binding.site]?.includes(formKind) ?? false)) return false;
    if (body.category !== binding.reason) return false;
  }

  if (isCancel(body)) {
    // A cancel rests on the consent for this one registration, not on a D05 grant.
    const authority = tab.cancelAuthority;
    if (input.active !== true || !authority || !authorizesCancel(authority, binding)) return false;
    // The numbers already in use are not taken again as the cancel request number.
    const { requestId, receiptId } = authority.scope;
    if ([requestId, receiptId, authority.grant, body.ref].includes(body.requestId)) return false;
  } else {
    // The grant must be active in the tab's original and match the binding.
    const grant = tab.grantRecord;
    if (grant === null || grant === undefined) return false;
    if (grant.active !== true || input.active !== grant.active) return false;
    if (grant.caseId !== binding.caseId || grant.grant !== binding.grant) return false;
    if (!grant.sites.includes(binding.site) || !grant.purposes.includes(binding.purpose)) return false;

    // A request number written before with a different body is not reused.
    if (requestIdReused(grant.requestIds, body)) return false;
  }

  // The post version must agree across the approval, the tab, and the post itself.
  if (binding.version !== tab.postVersion) return false;
  if (binding.answerVersion !== tab.current.answerVersion) return false;

  if (!(tab.remaining > 0)) return false;
  return true;
}

const RESET = Symbol("reset");

/** Only a non-empty receipt number is a confirmed result. Everything else is unresolved. */
function isReceipted(outcome: SendOutcome | undefined): boolean {
  return typeof outcome?.receiptId === "string" && outcome.receiptId.trim() !== "";
}

/** A rejection code counts as final only when the site documents it. */
function documentedRejection(outcome: SendOutcome | undefined, documented: readonly string[]): string | undefined {
  const code = typeof outcome?.rejectCode === "string" ? outcome.rejectCode : undefined;
  return code !== undefined && documented.includes(code) ? code : undefined;
}

/**
 * The R09 write seam for a single report. Reads the tab once, runs every check,
 * reserves quota, approval and the attempt together, and only then makes one call.
 * The input's `remaining`, `current`, and `active` are checked against the tab's
 * original; the tab's values win.
 */
export async function sendWrite(input: WriteInput, ports: WritePorts): Promise<WriteResult> {
  const tab = ports.readTab();
  if (ports.reset?.fired() === true) {
    ports.invalidate?.();
    return stop(input);
  }
  if (!mayReport(input, tab)) return stop(input);

  // Only the allowed fields are copied, so nothing else from the input reaches the call.
  const source = input.body;
  const body: WriteBody = isHash(source)
    ? { kind: "HASH", ref: source.ref, requestId: source.requestId }
    : isCancel(source)
      ? { kind: "CANCEL", ref: source.ref, requestId: source.requestId }
      : isProtect(source)
        ? { kind: "PROTECT", ref: source.ref, requestId: source.requestId }
        : { postId: source.postId, formId: source.formId, category: source.category, requestId: source.requestId };
  const { binding } = input.approval;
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

  const sending = ports.send({ ...body }).catch((): undefined => undefined);
  const interrupted: Promise<typeof RESET> = ports.reset ? ports.reset.once.then((): typeof RESET => RESET) : new Promise(() => {});
  const settled = await Promise.race([sending, interrupted]);

  // A RESET during the send: try to cancel, keep the attempt and request number, never resend.
  if (settled === RESET) {
    void ports.cancel?.(body.requestId).catch(() => undefined);
    ports.invalidate?.();
  }
  const outcome = settled === RESET ? undefined : settled;

  const receipted = isReceipted(outcome);
  const rejectCode = receipted ? undefined : documentedRejection(outcome, ports.documentedRejectCodes ?? []);
  return {
    state: receipted || rejectCode !== undefined ? "SENT" : "UNRESOLVED",
    args: body,
    site: binding.site,
    requestId: body.requestId,
    attempt,
    attempted: true,
    remaining: reserved.remaining,
    calls: 1,
    ...(rejectCode !== undefined ? { rejectCode } : {}),
  };
}
