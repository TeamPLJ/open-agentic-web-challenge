import { exact, positive, validSite } from "../../platform/common.ts";
import { readArgs, type Reply } from "../../platform/registry/index.ts";
import type { SiteWindow } from "../drafting/preview.ts";
import { isExactText, isPlainRecord } from "../eligibility/check-eligibility.ts";
import { siteOrigin } from "../executor/public-lookup.ts";
import type { purposeUsage } from "../executor/purpose-usage.ts";
import { isReferenceReceipt, reportStatus } from "../restore/report-status.ts";
import { statusChannel, type LoginMap } from "../restore/status-channel.ts";
import type { Attempt, HashBody, ProtectBody, WriteResult } from "../write/send-write.ts";
import { isOneOf, REJECT_CODES, samePair, type Entry } from "./entry.ts";
import { updateCard } from "./update-card.ts";

type Purpose = "HASH" | "PROTECT";
type Sent = {
  attempt: Attempt; space?: number; body: HashBody | ProtectBody;
  result?: Exclude<WriteResult, { state: "STOP" }>;
};
type Options = {
  usage: ReturnType<typeof purposeUsage>; sessions: LoginMap; peer?: SiteWindow; changed: () => void;
};
type Protection = { requestId: string; receiptId: string; registration: string; enabledAtReceipt?: boolean };
type View = { failed?: boolean; message: string; canCheck: boolean; busy: boolean; entry?: Entry; protection?: Protection };

// Check the wire shape before R10 projects a reply onto its allowed fields.
// R10 separately binds the site and number to the actual call.
export function validDirectReply(purpose: Purpose, raw: unknown): boolean {
  try {
    if ((purpose !== "HASH" && purpose !== "PROTECT") || !isPlainRecord(raw)) return false;
    for (const key of Reflect.ownKeys(raw)) {
      const field = Object.getOwnPropertyDescriptor(raw, key);
      if (typeof key !== "string" || !field?.enumerable || !Object.hasOwn(field, "value")) return false;
    }
    if (isReferenceReceipt(purpose, raw)) return purpose === "HASH" || ("enabled" in raw && raw.enabled === true);
    return exact(raw, ["code", "stored"]) && raw.stored === 0 && isOneOf(REJECT_CODES, raw.code);
  } catch { return false; }
}

function sameAttempt(a: Attempt, b: Attempt) {
  return samePair(a, b) && a.caseId === b.caseId && a.account === b.account &&
    a.purpose === b.purpose && a.target === b.target;
}

function protectionOf(reply: Reply, direct: boolean): Protection | undefined {
  if (!("registration" in reply)) return;
  const { requestId, receiptId, registration } = reply;
  return { requestId, receiptId, registration, ...(direct && { enabledAtReceipt: reply.enabled }) };
}

// Pin only the attempt and D13 result. Neither the source nor a view can retarget a later lookup.
function initial({ attempt, body, result, space }: Sent) {
  const { site, account, caseId, requestId, purpose, target } = attempt;
  const args = readArgs(body);
  if (!validSite(site) || !isExactText(caseId) || !isExactText(account) ||
      (purpose !== "PROTECT" && !(purpose === "HASH" && site === "SOCIAL")) ||
      !args || args.kind !== purpose || args.ref !== target || args.requestId !== requestId) return;
  const pair = { site, requestId };
  const card = { caseId, sites: [site], accountVerified: true, attempts: [pair], waiting: [] };
  let protection: Protection | undefined;
  const outcome = result?.outcome ?? { state: "UNKNOWN_OUTCOME", requests: [pair], write: false, attempt };
  if (result !== undefined) {
    const sent = readArgs(result.args);
    if (result.calls !== 1 || result.attempted !== true || !samePair(pair, result) ||
        !sameAttempt(attempt, result.attempt) || !sent || sent.kind !== purpose ||
        sent.ref !== target || sent.requestId !== requestId || !result.outcome) return;
    if ("response" in outcome) {
      const reply = outcome.response;
      if (result.state !== "SENT" || !exact(outcome, ["response"]) || !validDirectReply(purpose, reply) ||
          !isReferenceReceipt(purpose, reply) || !samePair(pair, reply)) return;
      protection = protectionOf(reply, true);
    } else if (outcome.state === "UNKNOWN_OUTCOME") {
      if (result.state !== "UNRESOLVED" || !sameAttempt(attempt, outcome.attempt) || outcome.write !== false ||
          !exact(outcome, ["state", "attempt", "requests", "write"])) return;
    } else if (outcome.state !== "REJECTED" || result.state !== "SENT" || outcome.write !== false ||
        !exact(outcome, ["state", "code", "requests", "write"])) return;
  }
  const updated = updateCard({ ...card, entries: [], ...outcome });
  if (!("entries" in updated) || updated.entries.length !== 1) return;
  return { site, account, caseId, requestId, space, purpose, card, entry: updated.entries[0], protection } as const;
}

export function referenceDelivery(sent: Sent, { usage, sessions, peer, changed }: Options) {
  let pinned: ReturnType<typeof initial>;
  try { pinned = initial(sent); } catch { /* An unreadable attempt cannot authorize a lookup. */ }
  if (!pinned) return {
    view: (): View => ({ message: "The original request could not be verified. Do not resend.", canCheck: false, busy: false }),
    check: async () => false, stop() {},
  };
  const { site, account, caseId, requestId, space, purpose, card } = pinned;
  let { entry, protection } = pinned;
  function currentLogin() {
    const login = sessions.get(site);
    if (!login || login.site !== site || login.origin !== siteOrigin(site) || login.account !== account ||
        !positive(space) || login.space !== space || !isExactText(login.session) || !isExactText(login.tab) ||
        !Number.isSafeInteger(login.expires) || Date.now() >= login.expires) return;
    return login;
  }
  function current() {
    const login = currentLogin();
    const target = login && peer?.(site);
    if (login && target && !target.closed)
      return { site, account, requestId, caseId, session: login.session, space: login.space };
  }

  const engine = reportStatus({
    usage, reference: purpose, restored: false, current, changed, history: "UNKNOWN",
    open: async (signal, prepare) => {
      const login = currentLogin();
      if (!peer || !login) return;
      const { tab, session, expires } = login;
      return statusChannel(peer, { ...login }, site, false, signal, prepare, () => {
        const live = currentLogin();
        return live?.tab === tab && live.session === session && live.expires === expires;
      });
    },
    accept(raw) {
      if (!current() || entry.code !== "UNKNOWN_OUTCOME" || !isPlainRecord(raw)) return false;
      const receipt = isReferenceReceipt(purpose, raw) ? raw : undefined;
      const updated = updateCard({ ...card, entries: [entry], ...(receipt ? { response: receipt } :
        { lookupCode: raw.code, requests: card.attempts }) });
      if (!("entries" in updated) || updated.entries.length !== 1) return false;
      entry = updated.entries[0];
      if (receipt) protection = protectionOf(receipt, false);
      return true;
    },
  });

  let checkFailed = false;
  function view(): View {
    const { busy, history, directCheck } = engine.view();
    const login = sessions.get(site);
    if (login && (login.account !== account || login.site !== site || (space !== undefined && login.space !== space)))
      return { busy, canCheck: false, message: "Switch to the original demo account and space. Do not resend." };
    const result = { busy, failed: checkFailed || history === "LOOKUP_FAILED" || history === "NOT_FOUND", entry: { ...entry }, ...(protection && { protection: { ...protection } }) };
    if (entry.receiptId) return { ...result, canCheck: false,
      message: "Demo receipt · " + entry.receiptId + (protection ? ". Current protection is unverified." : ". Fingerprint processed.") };
    if (entry.code === "REJECTED") return { ...result, canCheck: false, message: "Request rejected · " + entry.rejectCode };
    const state = usage.statusState(site, requestId);
    const available = !directCheck && !state.restored && positive(state.statusReads);
    const canCheck = !busy && available && !!current();
    const message = busy ? "Checking the original number." : !available ? "No further checks are available here." :
      !canCheck ? "Sign in to the original demo site and keep its window open." :
      history === "NOT_FOUND" ? "No match found. Verify the account before one recheck." :
      history === "LOOKUP_FAILED" ? "Lookup failed. You can check once more." : "Outcome unknown. Check the original number.";
    return { ...result, canCheck, message: message + " Do not resend." };
  }

  async function check() {
    if (!view().canCheck) return false;
    const login = { ...currentLogin() };
    const ok = await engine.check("manual");
    const live = currentLogin();
    if (live && live.session === login.session && live.tab === login.tab && live.expires === login.expires)
      checkFailed = !ok;
    return ok;
  }
  return { view, check, stop: engine.stop };
}
