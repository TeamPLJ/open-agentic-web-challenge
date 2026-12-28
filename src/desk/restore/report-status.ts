import { validRegistration, exact, validSite, type Site } from "../../platform/common.ts";
import { requestNumber } from "../../platform/draft/index.ts";
import { REPORT_PREFIX } from "../../platform/inbox/index.ts";
import type { Reply } from "../../platform/registry/index.ts";
import { createSessionTab, type SessionTab } from "../../runtime/read/read-session.ts";
import { isReportReply } from "../../runtime/read/report-reply.ts";
import { planStatusCheck } from "../../runtime/recover/plan-status-check.ts";
import { settleStatusReply } from "../../runtime/recover/settle-status-reply.ts";
import type { History, StatusReply } from "../../runtime/recover/types.ts";
import { isPlainRecord } from "../eligibility/check-eligibility.ts";
import type { purposeUsage } from "../executor/purpose-usage.ts";
import { issueGrant } from "../grants/issue-grant.ts";

type Original = { caseId: string; site: Site; account: string; session: string; space: number; requestId: string };
type Reference = "HASH" | "PROTECT";
type Options = {
  reference?: Reference;
  usage: ReturnType<typeof purposeUsage>;
  restored: boolean;
  current: () => Original | undefined;
  open: (signal: AbortSignal, prepare: (stage: "manifest" | "definition") => boolean) => Promise<((id: string) => Promise<unknown>) | undefined>;
  accept: (raw: unknown) => boolean;
  changed?: () => void;
  history: History;
};

// P15 keeps revision 1 even when P10 returns a different enabled value.
// Only the direct submission can attest to enabled at the time of receipt.
export function isReferenceReceipt(purpose: Reference, raw: unknown): raw is Reply {
  const keys = ["site", "requestId", "receiptId", "code", "revision"];
  if (purpose === "PROTECT") keys.push("registration", "enabled");
  if (!exact(raw, keys) || !validSite(raw.site) || !requestNumber(raw.requestId) ||
      raw.requestId.startsWith(REPORT_PREFIX) || !requestNumber(raw.receiptId) ||
      raw.code !== "RESOLVED" || raw.revision !== 1) return false;
  if (purpose === "HASH") return raw.site === "SOCIAL";
  return purpose === "PROTECT" && validRegistration(raw.registration) && typeof raw.enabled === "boolean";
}

function isStatusReply(purpose: Reference | undefined, raw: unknown, site: Site, id: string): raw is StatusReply {
  if (purpose === undefined) return isReportReply(raw, site, id);
  if (!isPlainRecord(raw)) return false;
  if (raw.code === "NOT_FOUND" || raw.code === "LOOKUP_FAILED") return exact(raw, ["code"]);
  return isReferenceReceipt(purpose, raw) && raw.site === site && raw.requestId === id;
}

const interval = 15_000;
const lifetime = 60_000;
const closed = (history: History) => ["RESOLVED", "DECLINED", "NO_ACTION", "NOT_ACCEPTED_FINAL"].includes(history);
const manualOnly = (history: History) => ["NOT_FOUND", "NEED_INFO", "AWAITING_CLOSE"].includes(history);

function sameNumber(a: Original, b?: Original) {
  return !!b && a.caseId === b.caseId && a.site === b.site && a.requestId === b.requestId &&
    a.account === b.account && a.space === b.space;
}

function same(a: Original, b?: Original) {
  return sameNumber(a, b) && a.session === b?.session;
}

// A new file selection cannot reset a failure or fund a second recheck.
// Retain no receipt, file contents, login or authority here.
const restrictions = new WeakMap<Options["usage"], Map<string, History>>();

/** One engine per selected number. The UI owns the report timer (UTC milliseconds)
 * and invokes manual/enable only from a fresh user decision. */
export function reportStatus(opts: Options) {
  const { usage, restored, reference } = opts;
  const report = reference === undefined;
  const limits = restrictions.get(usage) ?? new Map<string, History>();
  if (restored) restrictions.set(usage, limits);
  const key = (v: Original) => JSON.stringify([v.site, v.requestId]);
  let history = opts.history;
  let holdSubmit = !closed(history);
  let running: AbortController | undefined;
  let auto: { original: Original; tab: SessionTab } | undefined;
  // A fresh login can authorize another manual read, but never move the
  // original number's history or its manual recheck to another account.
  let selected: Original | undefined;

  function current(): Original | undefined {
    try {
      const value = opts.current();
      if (!value) return;
      const { caseId, site, account, session, space, requestId } = value;
      if (validSite(site) && requestNumber(requestId) && Number.isSafeInteger(space) &&
          [caseId, account, session].every(s => typeof s === "string" && s.trim() !== "")) {
        const live = { caseId, site, account, session, space, requestId };
        if (!selected || sameNumber(selected, live)) return live;
      }
    } catch { /* A detached tab cannot authorize a read. */ }
  }

  function changed() {
    try { opts.changed?.(); } catch { /* Rendering cannot undo an R08 spend. */ }
  }

  function refresh(original: Original | undefined) {
    if (!auto) return;
    const scope = auto.tab.sessionScope;
    if (!same(auto.original, original) || Date.now() >= scope.expires || scope.nextAt >= scope.expires ||
        !scope.remaining || !usage.statusState(auto.original.site, auto.original.requestId).statusReads) auto = undefined;
  }

  function exhausted(original: Original) {
    if (history !== "NOT_FOUND" && history !== "LOOKUP_FAILED") return false;
    const state = usage.statusState(original.site, original.requestId);
    return (history === "NOT_FOUND" && state.rechecked) || (history === "LOOKUP_FAILED" && state.retries > 0);
  }

  function recall() {
    if (!restored || selected) return;
    const live = current();
    if (live) history = limits.get(key(live)) ?? opts.history;
  }

  function view() {
    recall();
    if (auto) refresh(current());
    const scope = auto?.tab.sessionScope;
    const subject = selected ?? current();
    const directCheck = !running && !!subject && exhausted(subject);
    return { history, busy: !!running, holdSubmit, directCheck, autoCheck: !!scope,
      ...(scope && { nextAt: scope.nextAt, expires: scope.expires, remaining: scope.remaining }) };
  }

  function stop() {
    if (!running && !auto) return;
    const task = running;
    running = undefined;
    auto = undefined;
    task?.abort();
    changed();
  }

  async function check(mode: "manual" | "enable" | "auto"): Promise<boolean> {
    recall();
    if (running || closed(history) || history === "CHECKING" ||
        (mode !== "manual" && mode !== "enable" && mode !== "auto")) return false;
    const original = current();
    refresh(original);
    if (!original || (mode !== "manual" && (restored || manualOnly(history)))) return false;
    const { caseId, site, account, session, requestId } = original;
    if (!report && (restored || mode !== "manual" || requestId.startsWith(REPORT_PREFIX) ||
        (reference !== "PROTECT" && !(reference === "HASH" && site === "SOCIAL")) ||
        !["UNKNOWN", "NOT_FOUND", "LOOKUP_FAILED"].includes(history))) return false;
    const state = usage.statusState(site, requestId);
    const retry = history === "LOOKUP_FAILED";
    const manualRecheck = history === "NOT_FOUND";
    if (restored !== state.restored || !Number.isSafeInteger(state.statusReads) ||
        state.statusReads < (restored ? 0 : 1) || (manualRecheck && state.rechecked) ||
        (retry && state.retries > 0)) return false;

    const start = Date.now();
    if (mode === "auto" && (!auto || start < auto.tab.sessionScope.nextAt)) return false;
    if (mode === "enable" && auto) return false;
    const attempt = { caseId, site, account, requestId };
    if (mode === "enable") {
      auto = { original, tab: createSessionTab({ ...attempt, session, remaining: Math.min(3, state.statusReads), enabled: true,
        interval, nextAt: start, expires: start + lifetime }) };
    } else if (mode === "manual") auto = undefined;

    const window = auto?.tab;
    const task = new AbortController();
    const signal = task.signal;
    const cancelled = new Promise<undefined>(resolve => signal.addEventListener("abort", () => resolve(undefined), { once: true }));
    // A suspended tab may wake up after the port timeout. Also fail closed if
    // the clock moved backwards during a read rather than extending consent.
    const expires = window?.sessionScope.expires ?? start + lifetime;
    const valid = () => {
      const now = Date.now();
      return running === task && now >= start && now < expires && same(original, current());
    };
    const action = { site, requestId, purpose: "STATUS" as const, valid, manualRecheck,
      restoreOnce: restored, expires };
    let sent = false;
    let answered = false;
    let accepted = false;
    running = task;
    try {
      changed();
      if (!usage.prepare(action, "session")) return false;
      // Only a checked site window with a live login and verified definition returns a port.
      const send = await Promise.race([opts.open(signal, stage => usage.prepare(action, stage)), cancelled]);
      if (typeof send !== "function" || !valid() || (window && window !== auto?.tab)) return false;
      const now = Date.now();
      const sessionScope = window && { ...window.sessionScope };
      const grantRecord = issueGrant({ caseId, sites: [site], requestIds: [requestId], grant: crypto.randomUUID(),
        purposes: ["STATUS"], consents: { statusCheck: true }, sessionScope, sameTab: true, session, account, now });
      const { retries, spent } = usage.statusState(site, requestId);
      const plan = planStatusCheck({ ...attempt, attempt, requests: [{ site, requestId }], history, newGrant: grantRecord,
        login: true, fresh: true, sameTab: true, session, sessionScope, now, spent, retry, retries,
        report, manualRecheck, manualFollowup: history === "NEED_INFO" || history === "AWAITING_CLOSE" });
      if ("state" in plan) return false;

      const read = usage.readStatus(action, { ...plan, retry, restored, remaining: 0, caseId, session, account,
        now, sessionScope, spent, grantRecord, manifest: true, discovery: true, execute: true,
        bound: true, active: grantRecord.active, ready: true },
        { callRemote: () => {
          sent = true;
          selected = original;
          return send(plan.args.requestId);
        } }, window);
      const result = await Promise.race([read, cancelled]);
      if (!result || !("reply" in result) || !valid()) return false;
      const reply = result.reply;
      if (!isStatusReply(reference, reply, site, requestId)) return false;
      answered = true;
      // D13 verifies the live receipt and revision. Publish both decisions
      // together, with no await or render between them.
      if (opts.accept(structuredClone(reply)) !== true || running !== task) return false;
      const next = settleStatusReply({ attempt, history, reply, report });
      history = next.history;
      if (restored) {
        if (history === "NOT_FOUND" || history === "LOOKUP_FAILED") limits.set(key(original), history);
        else limits.delete(key(original));
      }
      holdSubmit = next.holdSubmit;
      if (!next.autoCheck || exhausted(original)) auto = undefined;
      accepted = true;
      return true;
    } catch {
      return false;
    } finally {
      if (running === task) {
        running = undefined;
        // A lost reply ends the lookup without reopening a restricted history.
        // A D13 rejection leaves the previous verified state intact.
        if (sent && !answered && !retry && !manualOnly(history)) history = "UNKNOWN";
        if (!accepted) auto = undefined;
        task.abort();
        changed();
      }
    }
  }

  return { check, view, stop };
}
