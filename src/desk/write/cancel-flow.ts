import {
  cancellationFromDesk, confirmationFromDesk, issueCancellationAuthority, type Scope,
} from "../../platform/cancel/desk.ts";
import { positive, validSite } from "../../platform/common.ts";
import { canProtect } from "../../platform/enroll/index.ts";
import type { Lookup } from "../../platform/status/index.ts";
import { ALLOWED } from "../address/check-address.ts";
import { approveDraft } from "../approval/approve-draft.ts";
import { isOneOf, REJECT_CODES } from "../card/entry.ts";
import { isExactText, isPlainRecord } from "../eligibility/check-eligibility.ts";
import type { purposeUsage } from "../executor/purpose-usage.ts";
import { resetOnAbort } from "./reset-signal.ts";
import { sendWrite, type Attempt, type Binding, type CancelBody, type ResetSignal, type WriteResult } from "./send-write.ts";

type Reservation = {
  send(body: CancelBody): Promise<unknown>;
  release(): Promise<void>;
  expiresAt: number;
};
type Options = {
  usage: ReturnType<typeof purposeUsage>;
  resetSignal: () => ResetSignal;
  remaining: number;
  restored: boolean;
  changed?: (row: Entry) => void;
  reserve(body: CancelBody, tag: string, signal: AbortSignal): Promise<Reservation | undefined>;
};
type Input = {
  scope: Scope;
  space?: number;
  reason: string;
  context: { receipt: Lookup; version: number; pending: boolean };
  tag: string;
  valid: () => boolean;
  expiresAt: number;
};
export type Draft = { binding: Binding; body: CancelBody; tag: string; expiresAt: number };
type Entry = {
  space?: number;
  version?: number;
  attempt: Attempt;
  body: CancelBody;
  protectionRequestId: string;
  protectionReceiptId: string;
  result?: Exclude<WriteResult, { state: "STOP" }>;
};

const stop = (): WriteResult => ({ state: "STOP", attempted: false, calls: 0 });

// The displayed draft and the live selection must still contain exactly the saved data.
function same(saved: object, live: unknown): boolean {
  if (!isPlainRecord(live) || Reflect.ownKeys(live).length !== Object.keys(saved).length) return false;
  return Object.entries(saved).every(([key, value]) => {
    const field = Object.getOwnPropertyDescriptor(live, key);
    if (!field?.enumerable || !Object.hasOwn(field, "value")) return false;
    return value !== null && typeof value === "object" ? same(value, field.value) : field.value === value;
  });
}

// Validate before R10 projects a first receipt onto its public fields.
function directReply(scope: Scope, attempt: Attempt, raw: unknown) {
  const { site } = attempt;
  if (!validSite(site) || site !== scope.site || !isPlainRecord(raw)) return null;
  const reply: Record<string, unknown> = Object.create(null);
  for (const key of Reflect.ownKeys(raw)) {
    const field = Object.getOwnPropertyDescriptor(raw, key);
    if (typeof key !== "string" || !field?.enumerable || !Object.hasOwn(field, "value")) return null;
    reply[key] = field.value;
  }
  if (Object.keys(reply).length === 2 && reply.stored === 0 && isOneOf(REJECT_CODES, reply.code)) return reply;
  return confirmationFromDesk(scope, { ...attempt, site }, reply).state === "CLOSED" ? reply : null;
}

async function release(port?: Reservation) {
  try { await port?.release(); } catch { /* The site still owns the unused reservation's expiry. */ }
}

// The caller's valid() owns the current login, selection and outstanding-number hold.
export function cancelFlow(options: Options) {
  const limit = positive(options.remaining) ? options.remaining : 0;
  const entries: Entry[] = [];
  const allowance = options.usage.submissions(limit, () => entries.length);
  const { remaining } = allowance;
  let version = 0;
  let controller: AbortController | undefined;
  let submit: ((draft: Draft) => Promise<WriteResult>) | undefined;

  function withdraw() {
    version++;
    submit = undefined;
    const previous = controller;
    controller = undefined;
    previous?.abort();
  }

  function prepare(input: Input, consented: boolean): Draft | undefined {
    withdraw();
    const answerVersion = version;
    try {
      if (consented !== true || options.restored !== false || !remaining()) return;
      const { scope, reason, context, tag, valid, expiresAt } = input;
      const reset = options.resetSignal();
      if (!canProtect(scope.site, reason) || !isExactText(tag) || tag === "*" || !positive(expiresAt) || Date.now() >= expiresAt ||
          reset.fired() || !positive(context.version) || context.pending !== false || valid() !== true) return;
      const authority = issueCancellationAuthority(scope, context.receipt, consented, context.pending);
      if (!authority) return;
      const space = input.space;
      const { caseId, site, account, session, registration, requestId, receiptId } = authority.scope;
      const origin = ALLOWED.find(entry => entry.site === site)?.host;
      if (!origin) return;
      const saved = { receipt: structuredClone(context.receipt), version: context.version, pending: false };
      const current = () => {
        try {
          return valid() === true && input.valid === valid && input.tag === tag && input.reason === reason &&
            input.expiresAt === expiresAt && same(authority.scope, input.scope) && same(saved, input.context) &&
            answerVersion === version && !reset.fired() && options.restored === false && Date.now() < expiresAt;
        } catch { return false; }
      };
      const action = { site, purpose: authority.purpose, expires: expiresAt, requestId: "", valid: current };
      if (!options.usage.prepare(action, "number")) return;
      const body = cancellationFromDesk(scope, context.receipt, authority, consented, context.pending, () => crypto.randomUUID());
      if ("state" in body || !current()) return;
      action.requestId = body.requestId;
      const binding = { caseId, site, account, session, origin, reason, grant: authority.grant, action: "cancel",
        purpose: authority.purpose, target: registration, version: saved.version, answerVersion };
      const draft = { binding, body, tag, expiresAt };
      const retire = () => { if (version === answerVersion) withdraw(); };
      controller = new AbortController();
      const { signal } = controller;
      void reset.once.then(retire);

      submit = async displayed => {
        let port: Reservation | undefined;
        let entry: Entry | undefined;
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          if (!same(draft, displayed) || !current() || !remaining()) return stop();
          const approved = approveDraft({ binding, body, approved: true, active: true, cancelAuthority: authority,
            postVersion: saved.version, restored: options.restored, sent: false });
          if (!("once" in approved) || !("kind" in approved.body) || approved.body.kind !== "CANCEL" ||
              !options.usage.prepare(action, "reservation")) return stop();
          const approvedBody: CancelBody = { ...approved.body, kind: approved.body.kind };

          const interrupted = resetOnAbort(signal);
          timer = setTimeout(retire, Math.min(expiresAt - Date.now(), 2_147_483_647));
          const pending = options.reserve({ ...body }, tag, signal);
          port = await Promise.race([pending, interrupted.once.then(() => undefined)]);
          if (!port) {
            // An adapter may finish acquiring the lock even after it has received abort.
            void pending.then(release, () => {});
            return stop();
          }
          const reserved = port;
          const ready = () => current() && same(draft, displayed) && remaining() > 0 &&
            positive(reserved.expiresAt) && Date.now() < reserved.expiresAt;
          if (!ready() || typeof reserved.send !== "function" || typeof reserved.release !== "function") return stop();

          const result = await sendWrite({
            approval: { once: approved.once, binding: approved.binding, body: approvedBody }, body, current: binding,
            postVersion: saved.version, grantRecord: null, active: true, attempted: false,
            restored: options.restored, remaining: remaining(), unresolved: [],
          }, {
            reset: interrupted,
            readTab: () => ({
              current: binding, postVersion: saved.version, restored: options.restored, grantRecord: null,
              cancelAuthority: ready() ? authority : null, remaining: remaining(), unresolved: [],
            }),
            reserve: options.usage.writeReserve(action, ({ attempt }) => {
              if (!ready()) return null;
              entry = { attempt: { ...attempt }, body: { ...body }, protectionRequestId: requestId, protectionReceiptId: receiptId };
              if (space !== undefined) Object.assign(entry, { space, version: saved.version });
              entries.push(entry);
              const pinned = entry;
              queueMicrotask(() => options.changed?.(structuredClone(pinned)));
              return { remaining: remaining() };
            }),
            send: async args => {
              if (!entry || !("kind" in args) || args.kind !== "CANCEL") return null;
              const raw = await reserved.send(args);
              return current() ? directReply(authority.scope, entry.attempt, raw) : null;
            },
          });
          if (entry && result.state !== "STOP") {
            entry.result = structuredClone(result);
            options.changed?.(structuredClone(entry));
          }
          return result;
        } catch (error) {
          if (entry) throw error;
          return stop();
        } finally {
          clearTimeout(timer);
          if (!entry) await release(port);
          retire();
        }
      };
      return structuredClone(draft);
    } catch { return; }
  }

  return { prepare, withdraw, allowance, attempts: () => structuredClone(entries), approve(draft: Draft) {
    const once = submit;
    submit = undefined;
    return once ? once(draft) : Promise.resolve(stop());
  } };
}
