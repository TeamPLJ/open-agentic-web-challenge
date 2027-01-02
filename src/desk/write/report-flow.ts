import type { Entry as CardEntry } from "../card/entry.ts";
import { validSite } from "../../platform/common.ts";
import { approveDraft } from "../approval/approve-draft.ts";
import { resetOnAbort } from "./reset-signal.ts";
import {
  sendWrite, type Approval, type Attempt, type GrantRecord, type Material, type HashBody, type ProtectBody, type ReportBody, type ResetSignal, type WriteResult,
} from "./send-write.ts";

export type Options = {
  remaining: number;
  usage: ReturnType<typeof import("../executor/purpose-usage.ts").purposeUsage>;
  availableMs: () => number;
  resetSignal: () => ResetSignal;
  changed?: () => void;
};
type Read = () => { approval: Approval; grantRecord: GrantRecord; signal: AbortSignal; expiresAt: number; space?: number; material?: Material; checkedAt?: string } | undefined;
type ReferenceBody = HashBody | ProtectBody;
type Open<B> = (signal: AbortSignal) => Promise<((body: B) => Promise<unknown>) | undefined>;
type Entry<B> = { space?: number; attempt: Attempt; body: B; result?: Exclude<WriteResult, { state: "STOP" }> };

function stop(): WriteResult {
  return { state: "STOP", attempted: false, calls: 0 };
}

// D12 returns fresh, exact copies. Never hold a mutable book binding across the window check.
function snapshot<B extends ReportBody | ReferenceBody>(read: Read, accepts: (body: Approval['body']) => body is B) {
  let value: ReturnType<Read>;
  try { value = read(); } catch { return; }
  if (!value || value.signal.aborted || !Number.isSafeInteger(value.expiresAt) || Date.now() >= value.expiresAt) return;
  const { approval, grantRecord, signal, expiresAt } = value;
  const { binding, body, once } = approval;
  if (!body || typeof body !== "object" || !accepts(body)) return;
  if ("account" in grantRecord && grantRecord.account !== binding.account) return;
  if ("session" in grantRecord && grantRecord.session !== binding.session) return;
  const checked = approveDraft({ approved: once, binding, body, grantRecord, postVersion: binding.version,
    active: grantRecord.active, sent: false, restored: false });
  if (!("once" in checked)) return;
  const copy = checked.body;
  if ("kind" in copy && copy.kind !== "HASH" && copy.kind !== "PROTECT") return;
  const draft = "kind" in copy ? { ...copy, kind: copy.kind as "HASH" | "PROTECT" } : copy;
  if (!accepts(draft)) return;
  if ("kind" in draft && (!value.material || !value.checkedAt)) return;
  // D12 checked case, grant id, active status and the empty request list.
  const grantScope = JSON.stringify([grantRecord.sites, grantRecord.purposes,
    "account" in grantRecord && grantRecord.account, "session" in grantRecord && grantRecord.session]);
  return { approval: { once: checked.once, binding: checked.binding, body: draft },
    material: value.material, checkedAt: value.checkedAt,
    grantRecord, grantScope, signal, expiresAt, space: value.space };
}

function sameFields<T extends object>(a: T, b: T) {
  return (Object.keys(a) as (keyof T)[]).every(key => a[key] === b[key]);
}

/** One flow per case tab. Only the approval click may enter submit. */
export function reportFlow(options: Options) {
  return writeFlow(options, (body): body is ReportBody => !("kind" in body));
}

export function referenceWrites(options: Options) {
  return writeFlow(options, (body): body is ReferenceBody =>
    "kind" in body && (body.kind === "HASH" || body.kind === "PROTECT"));
}

// Separate ledgers keep references out of report counts and case-file restoration.
function writeFlow<B extends ReportBody | ReferenceBody>(options: Options, accepts: (body: Approval["body"]) => body is B) {
  const limit = Number.isSafeInteger(options.remaining) && options.remaining > 0 ? options.remaining : 0;
  const released = new Set<string>();
  const key = (attempt: Attempt) => JSON.stringify([attempt.caseId, attempt.site, attempt.account, attempt.requestId]);
  function canRelease(a: Attempt, status: CardEntry) {
    if (status.site !== a.site || status.requestId !== a.requestId || status.code !== "REJECTED" ||
        status.revision !== 0 || status.receiptId || released.has(key(a))) return false;
    const record = entries.find(e => key(e.attempt) === key(a) && e.attempt.target === a.target && e.attempt.purpose === a.purpose);
    const result = record?.result;
    if (result?.state === "UNRESOLVED") return status.rejectCode === "NOT_ACCEPTED_FINAL";
    // Only a verified zero-write rejection of this report can reopen review.
    // A conflicting number or in-progress request may already have a receipt.
    return a.purpose === "REPORT" && result?.state === "SENT" && "state" in result.outcome &&
      result.outcome.state === "REJECTED" && result.outcome.code === status.rejectCode &&
      (status.rejectCode === "INVALID" || status.rejectCode === "NOT_FOUND");
  }
  const preparing = new Set<Attempt>();
  let entries: Entry<B>[] = [];
  const allowance = options.usage.submissions(limit, () => entries.length);
  const { remaining } = allowance;

  function notify() {
    try { options.changed?.(); } catch { /* The next render reads the same ledger. */ }
  }

  async function submit(read: Read, open: Open<B>): Promise<WriteResult> {
    const reset = options.resetSignal();
    if (reset.fired() || !remaining()) return stop();
    const start = Date.now();
    const first = snapshot(read, accepts);
    if (!first) return stop();
    const { approval, expiresAt, signal: draft, grantScope, space } = first;
    const { binding, body } = approval;
    const { caseId, site, account, purpose, target } = binding;
    if (!validSite(site)) return stop();
    const { requestId } = body;
    const scope = { caseId, site, account, purpose, target, requestId };
    // Each number is single use. For reports a new number also requires
    // explicit reopening of the rejected target, just as in the review UI.
    function conflicts(other: Attempt, active: boolean) {
      return other.site === site && other.account === account &&
        (other.requestId === requestId || (active && other.target === target));
    }
    const blocked = () => entries.some(({ attempt, result }) =>
      conflicts(attempt, !released.has(key(attempt)) && (attempt.purpose === "REPORT" || result?.state !== "SENT" || "response" in result.outcome)));
    if (blocked() || [...preparing].some(other => conflicts(other, true))) return stop();

    const controller = new AbortController();
    const signal = AbortSignal.any([draft, controller.signal]);
    const interrupted = {
      fired: () => reset.fired() || signal.aborted,
      once: Promise.race([reset.once, resetOnAbort(signal).once]),
    };
    const abort = () => controller.abort();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let deadline = start + Math.min(2_147_483_647, Math.floor(options.availableMs()));
    function arm(until: number) {
      const ms = until - Date.now();
      if (!(ms > 0)) return false;
      clearTimeout(timer);
      timer = setTimeout(abort, ms);
      return true;
    }
    function current() {
      const now = snapshot(read, accepts);
      if (!now || now.space !== space || now.signal !== draft || now.expiresAt !== expiresAt || now.grantScope !== grantScope ||
          !sameFields(binding, now.approval.binding) || !sameFields(body, now.approval.body) ||
          interrupted.fired() || Date.now() >= deadline || !remaining() || blocked()) return;
      return now;
    }
    const action = { site, purpose: "kind" in body ? body.kind : "REPORT" as const, requestId, expires: expiresAt, valid: () => !!current() };
    let recorded: Entry<B> | undefined;
    preparing.add(scope);
    try {
      if (!arm(Math.min(deadline, expiresAt)) || !options.usage.prepare(action, "session")) return stop();
      const send = await Promise.race([open(signal), interrupted.once.then(() => undefined)]);
      if (typeof send !== "function" || interrupted.fired()) return stop();

      const writing = sendWrite({
        restored: false, approval, body, grantRecord: first.grantRecord, postVersion: binding.version,
        material: first.material, checkedAt: first.checkedAt,
        active: true, current: binding, attempted: false, unresolved: [], remaining: remaining(),
      }, {
        reset: interrupted,
        readTab: () => {
          const live = current();
          return {
            material: live?.material, checkedAt: live?.checkedAt,
            restored: false, grantRecord: live?.grantRecord ?? null, current: live?.approval.binding ?? binding,
            postVersion: live?.approval.binding.version ?? binding.version, remaining: remaining(),
            unresolved: entries.filter(e => !released.has(key(e.attempt)) && e.result?.state !== "SENT").map(e => e.attempt),
          };
        },
        reserve: options.usage.writeReserve(action, ({ attempt }) => {
          deadline = Math.min(deadline, Date.now() + Math.floor(options.availableMs()));
          if (!current() || Date.now() >= expiresAt || !arm(deadline)) return null;
          // An approval includes its number. Appending once consumes it even if read()
          // rebuilds the approval, and debits exactly one unit via entries.length.
          const entry = { ...(first.space !== undefined && { space: first.space }), attempt: { ...attempt }, body: { ...body } };
          entries = [...entries, entry];
          recorded = entry;
          return { remaining: remaining() };
        }),
        // A same-turn response can beat the RESET promise even after fired() is true.
        send: args => !accepts(args) ? Promise.resolve(null) : send(args).then(reply =>
          interrupted.fired() || Date.now() >= deadline ? null : reply),
        cancel: async () => abort(),
      });
      if (recorded) notify();
      const result = await writing;
      if (recorded && result.state !== "STOP") {
        recorded.result = structuredClone(result);
        notify();
      }
      return result;
    } catch (error) {
      if (recorded) throw error;
      return stop();
    } finally {
      clearTimeout(timer);
      preparing.delete(scope);
      if (!recorded || interrupted.fired()) abort();
    }
  }

  return { submit, canRelease, allowance,
    release(a: Attempt, status: CardEntry) { if (canRelease(a, status)) released.add(key(a)); },
    occupied: (target: string) => entries.some(e => e.attempt.target === target && !released.has(key(e.attempt))),
    attempts: () => structuredClone(entries), remaining };
}
