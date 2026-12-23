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

export type Approval = {
  once: boolean;
  binding: Binding;
  body: ReportBody;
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
  body: ReportBody;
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

/** The router's RESET signal: a provider, model, or key change on the connection. */
export type ResetSignal = {
  /** True once a RESET has been seen. */
  fired(): boolean;
  /** Resolves when a RESET arrives, including during a send. */
  once: Promise<void>;
};

export type WritePorts = {
  /** The router's RESET signal, checked before reserving and raced against the send. */
  reset: ResetSignal;
  /** Invalidates unused approvals and grants of the previous connection. */
  invalidate(): void;
  /** Tries to cancel an in-flight call. Its result does not change the returned state. */
  cancel(requestId: string): Promise<void>;
  /** Re-reads the current tab's original. Called once, right before sending. */
  readTab(): TabOriginal;
  /**
   * Atomically takes one unit of quota, consumes the approval and saves the attempt.
   * Returns the quota left after the take, or null if any part failed.
   */
  reserve(reservation: Reservation): { remaining: number } | null;
  /** Makes the one tool call. A throw or a missing receipt leaves the result unresolved. */
  send(args: ReportBody): Promise<SendOutcome>;
};

export type WriteResult =
  | { state: "STOP"; attempted: boolean; calls: 0 }
  | {
      state: "SENT" | "UNRESOLVED";
      args: ReportBody;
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

const BODY_KEYS = ["postId", "formId", "category", "requestId"] as const satisfies readonly (keyof ReportBody)[];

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
function bindingMatches(approval: Approval, body: ReportBody, current: Binding): boolean {
  for (const key of BINDING_KEYS) {
    if (approval.binding[key] !== current[key]) return false;
  }
  for (const key of BODY_KEYS) {
    if (approval.body[key] !== body[key]) return false;
  }
  return true;
}

/** Every rule that must hold before the one tool call. Any failure is a STOP with no call. */
function mayReport(input: WriteInput, tab: TabOriginal): boolean {
  const { approval, body } = input;
  const { binding } = approval;

  if (tab.restored !== false) return false;
  if (input.attempted !== false) return false;
  if (approval.once !== true) return false;
  if (binding.purpose !== "REPORT" || binding.action !== "report") return false;
  if (!bindingMatches(approval, body, tab.current)) return false;

  // The approval must name a session and the origin of the target site.
  if (binding.session.trim() === "") return false;
  if (ORIGIN_BY_SITE[binding.site] !== binding.origin) return false;

  // The post number must be the one the approved target names.
  if (binding.target !== `${binding.site}/${body.postId}`) return false;
  if (body.requestId.trim() === "") return false;

  // Form must belong to the target site, and the reason must match the issued category.
  const kind = FORM_KIND[body.formId];
  if (kind === undefined || !(KINDS_BY_SITE[binding.site]?.includes(kind) ?? false)) return false;
  if (body.category !== binding.reason) return false;

  // The grant must be active in the tab's original and match the binding.
  const grant = tab.grantRecord;
  if (grant === null || grant === undefined) return false;
  if (grant.active !== true || input.active !== grant.active) return false;
  if (grant.caseId !== binding.caseId || grant.grant !== binding.grant) return false;
  if (!grant.sites.includes(binding.site) || !grant.purposes.includes(binding.purpose)) return false;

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

/**
 * The R09 write seam for a single report. Reads the tab once, runs every check,
 * reserves quota, approval and the attempt together, and only then makes one call.
 * The input's `remaining`, `current`, and `active` are checked against the tab's
 * original; the tab's values win.
 */
export async function sendWrite(input: WriteInput, ports: WritePorts): Promise<WriteResult> {
  const tab = ports.readTab();
  if (ports.reset.fired()) {
    ports.invalidate();
    return stop(input);
  }
  if (!mayReport(input, tab)) return stop(input);

  const body: ReportBody = {
    postId: input.body.postId,
    formId: input.body.formId,
    category: input.body.category,
    requestId: input.body.requestId,
  };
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
  const interrupted = ports.reset.once.then((): typeof RESET => RESET);
  const settled = await Promise.race([sending, interrupted]);

  // A RESET during the send: try to cancel, keep the attempt and request number, never resend.
  if (settled === RESET) {
    void ports.cancel(body.requestId).catch(() => undefined);
    ports.invalidate();
  }
  const outcome = settled === RESET ? undefined : settled;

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
