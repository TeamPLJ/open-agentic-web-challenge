import { ALLOWED } from "../address/check-address.ts";
import { isPostId, isSiteService, isVersion } from "../candidates/dedup-candidate.ts";
import { isHarmType, isPlainRecord, isText, type HarmType } from "../eligibility/check-eligibility.ts";

/** What the user saw and approved besides the body. */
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

export type ReportBody = { postId: string; formId: string; category: string; requestId: string };

/** A copy fingerprint, a protection or its cancellation. */
export type RefBody = { kind: string; ref: string; requestId: string };

export type ApprovalResult =
  | { once: true; binding: Binding; body: ReportBody | RefBody }
  | { state: "STOP"; calls: 0 };

const STOP = { state: "STOP", calls: 0 } as const;

type Form = { service: string; reasons: readonly HarmType[] };

const NOT_IMPERSONATION: readonly HarmType[] = ["NCII", "SYNTHETIC"];

/** The platform report forms: the service each one reports to and the reasons it takes. */
const FORMS = new Map<string, Form>([
  ["F1", { service: "PROFILE", reasons: NOT_IMPERSONATION }],
  ["F2", { service: "PROFILE", reasons: ["IMPERSONATION"] }],
  ["I1", { service: "PHOTO", reasons: NOT_IMPERSONATION }],
  ["I2", { service: "PHOTO", reasons: ["IMPERSONATION"] }],
  ["Y1", { service: "VIDEO", reasons: NOT_IMPERSONATION }],
]);

type RefAction = { purpose: string; takes: (site: string, reason: HarmType) => boolean };

/** The actions on a copy or registration: the one purpose of each, and the sites and reasons it takes. */
const REF_ACTIONS = new Map<string, RefAction>([
  ["submit_hash", { purpose: "HASH", takes: (site, reason) => site === "SOCIAL" && reason !== "IMPERSONATION" }],
  ["protect", {
    purpose: "PROTECT",
    takes: (site, reason) => reason === "SYNTHETIC" || (site === "SOCIAL" && reason === "IMPERSONATION"),
  }],
  // The input does not tell where the registration was made, so no site or reason is ruled out.
  ["cancel", { purpose: "CANCEL", takes: () => true }],
]);

const BINDING_KEYS: readonly (keyof Binding)[] = [
  "reason", "caseId", "site", "account", "origin", "session", "grant", "purpose", "action", "target",
  "version", "answerVersion",
];
const REPORT_KEYS: readonly (keyof ReportBody)[] = ["postId", "formId", "category", "requestId"];
const REF_KEYS: readonly (keyof RefBody)[] = ["kind", "ref", "requestId"];

/** Whether the own keys of `value` are exactly `names`, none missing and none more. */
function hasOnlyKeys(value: object, names: readonly string[]): boolean {
  const keys: PropertyKey[] = Reflect.ownKeys(value);
  return keys.length === names.length && names.every((name) => keys.includes(name));
}

/** A non-blank string with no surrounding space. */
function isExact(value: unknown): value is string {
  return isText(value) && value === value.trim();
}

/*
 * The readers take each value once and return a new object of the checked values,
 * or `undefined` for what they cannot use. Only that copy is compared and returned.
 */

function readBinding(value: unknown): Binding | undefined {
  if (!isPlainRecord(value) || !hasOnlyKeys(value, BINDING_KEYS)) return undefined;
  const { reason, caseId, site, account, origin, session, grant, purpose, action, target } = value;
  const { version, answerVersion } = value;
  if (!isExact(reason) || !isExact(caseId) || !isExact(site) || !isExact(account)) return undefined;
  if (!isExact(origin) || !isExact(session) || !isExact(grant) || !isExact(purpose)) return undefined;
  if (!isExact(action) || !isExact(target) || !isVersion(version) || !isVersion(answerVersion)) return undefined;
  return { reason, caseId, site, account, origin, session, grant, purpose, action, target, version, answerVersion };
}

function readReportBody(value: unknown): ReportBody | undefined {
  if (!isPlainRecord(value) || !hasOnlyKeys(value, REPORT_KEYS)) return undefined;
  const { postId, formId, category, requestId } = value;
  if (!isPostId(postId) || !isExact(formId) || !isExact(category) || !isExact(requestId)) return undefined;
  return { postId, formId, category, requestId };
}

function readRefBody(value: unknown): RefBody | undefined {
  if (!isPlainRecord(value) || !hasOnlyKeys(value, REF_KEYS)) return undefined;
  const { kind, ref, requestId } = value;
  if (!isExact(kind) || !isExact(ref) || !isExact(requestId)) return undefined;
  return { kind, ref, requestId };
}

/**
 * Whether the grant record allows this site and purpose of this case. A grant that
 * holds `STATUS` or a request id is for looking up a report already sent.
 */
function isAllowedBy(record: unknown, { caseId, site, grant, purpose }: Binding): boolean {
  if (!isPlainRecord(record) || record.active !== true) return false;
  if (record.grant !== grant || record.caseId !== caseId) return false;
  const { sites, purposes, requestIds } = record;
  if (!Array.isArray(sites) || !sites.includes(site)) return false;
  if (!Array.isArray(purposes) || !purposes.includes(purpose) || purposes.includes("STATUS")) return false;
  return Array.isArray(requestIds) && requestIds.length === 0;
}

/** Whether `origin` is the host of the site, from D04's table. */
function isOriginOf(site: string, origin: string): boolean {
  return ALLOWED.some((entry) => entry.site === site && entry.host === origin);
}

/** Whether the report body names the post and the reason that were approved. */
function isApprovedReport({ postId, formId, category }: ReportBody, binding: Binding): boolean {
  if (binding.action !== "report" || binding.purpose !== "REPORT") return false;
  const form = FORMS.get(formId);
  if (!form || !isSiteService(binding.site, form.service)) return false;
  if (binding.target !== `${form.service}/${postId}`) return false;
  return binding.reason === category && (form.reasons as readonly string[]).includes(category);
}

/**
 * Whether the body names what was approved, for a site and a reason that take the
 * action. The reference is compared as it is: it is not a post to rebuild.
 */
function isApprovedRef({ kind, ref }: RefBody, { action, purpose, site, reason, target }: Binding): boolean {
  const rule = REF_ACTIONS.get(action);
  if (!rule || purpose !== rule.purpose) return false;
  if (kind !== purpose || ref !== target) return false;
  return isHarmType(reason) && rule.takes(site, reason);
}

/** The body of a report, when it is the one approved. */
function approvedReport(value: unknown, binding: Binding): ReportBody | undefined {
  const body = readReportBody(value);
  return body && isApprovedReport(body, binding) ? body : undefined;
}

/** The body of any other action, when it is the one approved. */
function approvedRef(value: unknown, binding: Binding): RefBody | undefined {
  const body = readRefBody(value);
  return body && isApprovedRef(body, binding) ? body : undefined;
}

/** The approval of a readable input, or STOP. Reading it may still throw. */
function decide(input: unknown): ApprovalResult {
  if (!isPlainRecord(input)) return STOP;
  const { grantRecord, postVersion, restored, approved, active, sent } = input;
  if (approved !== true || active !== true || sent !== false || restored !== false) return STOP;
  const binding = readBinding(input.binding);
  if (!binding || postVersion !== binding.version) return STOP;
  if (!isAllowedBy(grantRecord, binding) || !isOriginOf(binding.site, binding.origin)) return STOP;
  const body = binding.action === "report" ? approvedReport(input.body, binding) : approvedRef(input.body, binding);
  if (!body) return STOP;
  return { once: true, binding, body };
}

/**
 * Checks the body the user approved against the grant record and the context of
 * that approval, and gives a one-time approval for exactly that `binding` and
 * `body`. Pure: it neither calls a tool nor stores or sends anything. A refusal,
 * any mismatch or input it cannot read is STOP, never an exception. Unknown keys of
 * the input and the grant record are ignored; the binding and the body must hold
 * exactly their own keys.
 *
 * The caller's part:
 * - `approved` is true only when the user directly approved this `binding` and
 *   `body` as shown. Do not offer the approval action to the agent as a tool.
 * - `account`, `session` and `answerVersion` are compared with nothing here: hand
 *   over the account and session of the tab as it is now and the answer version of
 *   D11, and compare them again before sending.
 * - Read `postVersion` again from the current candidates.
 * - Do not approve a target that D10 holds, or that D11 blocks or is in a call
 *   that gave CONFLICT or HOLD, and discard the approval already given for it.
 * - Discard an unused approval when the basis, the scope of permission, the
 *   settings or the session changes, on an edit or a logout, and on withdrawal or
 *   at the end of the case.
 * - Keep approvals in memory only. Discard them when the browser brings the page
 *   back (`pageshow` with `persisted`).
 * - This does not spend the approval. The same input gives the same result, so the
 *   sending step (R09) must use it at most once.
 */
export function approveDraft(input: unknown): ApprovalResult {
  try {
    return decide(input);
  } catch {
    // A getter that throws, or a revoked proxy.
    return STOP;
  }
}
