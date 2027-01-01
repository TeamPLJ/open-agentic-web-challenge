import { decidingWithdrawal } from "../decision.ts";
import { siteLimits } from "./allowance.ts";
import { checkBudget, type BudgetBlocked, type BudgetInput, type BudgetResult, type Usage } from "../../runtime/engine/check-budget.ts";
import { createWithdrawTab } from "../../runtime/read/read-withdraw.ts";
import type { Site } from "../investigation/intake.ts";
import type { Budget } from "../investigation/checks.ts";
import { purposeUsage } from "./purpose-usage.ts";

export type Extendable = "remote" | "agent" | "seconds";
export type Limits = {
  limits: Usage;
  maximum: Record<Extendable, number>;
  add: Record<Extendable, number>;
  restored: boolean;
  chain: string[];
};
export type Phase = "manifest" | "definition" | "initialize" | "notifications/initialized" | "tools/list" |
  "tools/call" | "list" | "photo permission" | "photo" | "verify post" | "report context" | "space" | "planning" | "selection" | "local";
type Decision = { phase: Phase; site?: Site; input: BudgetInput; result: string; sent: boolean };
export type Extension = { limit: Extendable; amount: number; used: number; cap: number };

// Shared by the desk and connected build. Setup, space checks and image
// transfers spend the same allowance. Extensions require a fresh decision.
export function localLimits(): Limits {
  return { limits: { depth: 4, agent: 32, remote: 1000, parallel: 2, seconds: 300 },
    maximum: { agent: 40, remote: 1500, seconds: 600 }, add: { agent: 2, remote: 100, seconds: 150 },
    restored: false, chain: ["Planner"] };
}

const adjustable: Extendable[] = ["agent", "remote", "seconds"];
const dimensions: (keyof Usage)[] = ["depth", "agent", "remote", "parallel", "seconds"];
const natural = (value: number) => Number.isSafeInteger(value) && value >= 0;

function configured(input: Limits) {
  return typeof input?.restored === "boolean" && Array.isArray(input.chain) && input.chain.length > 0 &&
    input.chain.every(id => typeof id === "string" && /^[a-zA-Z0-9.:/_-]{1,160}$/.test(id)) &&
    dimensions.every(key => natural(input.limits?.[key])) && input.limits.parallel > 0 &&
    adjustable.every(key => natural(input.maximum?.[key]) && input.maximum[key] >= input.limits[key] &&
      natural(input.add?.[key]));
}

export class Blocked extends Error {
  readonly reason: BudgetBlocked;
  constructor(reason: BudgetBlocked) {
    super(reason.state);
    this.reason = reason;
  }
}

/** One per investigating tab. R08 owns the mutable balance. Every other
 * remote step reserves from that same balance at the fetch boundary. */
export function createReadLedger(config: Limits, statusReads = 0) {
  const ok = configured(config);
  const { limits, chain, maximum, add, restored } = structuredClone(ok ? config : localLimits());
  if (!ok || restored) limits.remote = 0;
  const tab = createWithdrawTab(limits.remote);
  const sites = siteLimits();
  const { allows } = sites;
  const purposes = purposeUsage(restored, () => ok, statusReads, sites);
  const queue = new Set<() => void>();
  const decisions: Decision[] = [];
  let agents = 0;
  let active = 0;
  let started = 0;
  let elapsed = 0;
  // Time between active intervals belongs to the tab's local report only.
  // Do not count setup before the first run or waits overlapping active work.
  let idleSince: number | undefined;
  let paused = 0;
  let timedOut = limits.seconds === 0;
  let responseBytes = 0;
  let requestBytes = 0;

  function runningMs() {
    return elapsed + (active ? performance.now() - started : 0);
  }
  function usage(): Usage {
    return { remote: limits.remote - tab.quota.remaining, agent: agents, seconds: Math.ceil(runningMs() / 1000),
      depth: chain.length, parallel: active };
  }

  function project(delegate?: string, remote = false, agent = false, joining = false): BudgetInput {
    const path = delegate ? [...chain, delegate] : [...chain];
    const projected = usage();
    // Once the executor timer fires the next step needs new time, even
    // when the rounded clock is exactly at the cap. Keep usage() factual.
    if (timedOut) {
      projected.seconds = Math.max(projected.seconds, limits.seconds + 1);
    }
    projected.depth = path.length;
    if (joining) projected.parallel++;
    if (remote) projected.remote++;
    if (agent) projected.agent++;
    return { chain: path, remoteStep: remote, projected, limits: { ...limits }, restored };
  }

  function judge(input: BudgetInput): BudgetResult {
    if (!ok) return { state: "INVALID" } as const;
    if (new Set(input.chain).size !== input.chain.length) return { state: "CYCLE" } as const;
    return checkBudget(input);
  }

  // A feasibility check for D17 only. No permission is issued and neither the
  // actual R06 limits nor the R08 balance change until a fresh user decision.
  function obstacle(delegate: string | undefined, remoteCalls: number, agentCalls: number) {
    const input = project(delegate);
    input.remoteStep = remoteCalls > 0;
    input.projected.remote += remoteCalls;
    input.projected.agent += agentCalls;
    if (!restored) {
      for (const key of adjustable) if (add[key] > 0) input.limits[key] = maximum[key];
    }
    const result = judge(input);
    return "allowed" in result ? undefined : result;
  }

  function preview(phase: Phase, site: Site, delegate: string) {
    const input = project(delegate, true);
    const result = judge(input);
    if (!("allowed" in result)) {
      decisions.push({ phase, site, input, sent: false, result: result.state });
      throw new Blocked(result);
    }
    return input;
  }

  function evaluate(phase: Phase, site: Site | undefined, input: BudgetInput) {
    const result = judge(input);
    const entry = { phase, site, input, result: "allowed" in result ? "ALLOWED" : result.state, sent: false };
    decisions.push(entry);
    if (!("allowed" in result)) throw new Blocked(result);
    return entry;
  }

  function internal(phase: "planning" | "selection" | "local", delegate?: string, site?: Site) {
    const agent = phase !== "local";
    evaluate(phase, site, project(delegate, false, agent));
    if (agent) agents++;
  }

  // Synchronous until the actual send starts. Only tools/call is debited by spendOne.
  function remote(phase: Phase, site: Site, delegate: string, send: () => void) {
    if (decidingWithdrawal() || !allows(site)) return false;
    // Avoid starting a one-use transfer or its post check in the last
    // rounded second. Once sent, a timeout cannot safely be retried.
    // Reserve at most a tenth of a short interval. Only an explicit
    // extension can reopen this boundary, with the original debit intact.
    if ((phase === "photo permission" || phase === "photo" || phase === "verify post") &&
        remainingMs() < Math.min(1000, limits.seconds * 100) && extension("seconds")) timedOut = true;
    const entry = evaluate(phase, site, project(delegate, true));
    const before = tab.quota.remaining;
    if (phase !== "tools/call") tab.quota.remaining--;
    send();
    entry.sent = tab.quota.remaining === before - 1;
    return entry.sent;
  }

  // A queue is a wait, not a second simultaneous attempt. Release wakes the
  // next waiter, which must acquire a slot and recheck its own authority.
  async function run<T>(signal: AbortSignal, task: () => Promise<T>): Promise<T> {
    while (ok && active >= limits.parallel && !signal.aborted) {
      await new Promise<void>(resolve => {
        const wake = () => {
          queue.delete(wake);
          signal.removeEventListener("abort", wake);
          resolve();
        };
        queue.add(wake);
        signal.addEventListener("abort", wake, { once: true });
      });
    }
    signal.throwIfAborted();
    const input = project(undefined, false, false, true);
    const result = judge(input);
    if (!("allowed" in result)) {
      decisions.push({ phase: "local", input, sent: false, result: result.state });
      throw new Blocked(result);
    }
    if (!active++) {
      started = performance.now();
      if (idleSince !== undefined) paused += started - idleSince;
      idleSince = undefined;
    }
    try {
      return await task();
    } finally {
      if (!--active) {
        idleSince = performance.now();
        elapsed += idleSince - started;
      }
      for (const wake of queue) wake();
    }
  }

  function extension(limit?: keyof Usage, startingPhotos = false): Extension | undefined {
    if (!ok || restored || (limit !== "agent" && limit !== "remote" && limit !== "seconds")) return;
    const amount = Math.min(add[limit], maximum[limit] - limits[limit]);
    const used = usage()[limit];
    // Starting a photo clock needs room for activation, ticket, image and
    // version check. Offer the same explicit decision before spending it.
    const required=limit==="remote" && startingPhotos ? 4 : 1;
    if (amount > 0 && used+required > limits[limit]) return { limit, amount, used, cap: limits[limit] };
  }

  function extend(offer: Extension, startingPhotos = false) {
    const fresh = extension(offer.limit,startingPhotos);
    if (!fresh || fresh.amount !== offer.amount || fresh.cap !== offer.cap || fresh.used !== offer.used) return false;
    limits[fresh.limit] += fresh.amount;
    if (fresh.limit === "seconds") timedOut = false;
    if (fresh.limit === "remote") tab.quota.remaining += fresh.amount;
    return true;
  }

  function budget(): Budget {
    return { ...project(), extendable: adjustable.filter(key => extension(key)) };
  }
  function transfer(request: number, response: number) {
    requestBytes += request;
    responseBytes += response;
  }
  function report() {
    return { used: usage(), remaining: tab.quota.remaining, limits: { ...limits }, requestBytes, responseBytes,
      purposes: purposes.report(),
      runningMs: runningMs(), pausedMs: paused + (idleSince === undefined ? 0 : performance.now() - idleSince),
      decisions: structuredClone(decisions) };
  }
  // Transport timeouts use a positive timer delay. A new number or submission
  // needs actual time left, including an explicit executor deadline.
  function remainingMs() {
    return timedOut || !ok || restored ? 0 :
      Math.max(0, Math.min(2_147_483_647, Math.floor(limits.seconds * 1000 - runningMs())));
  }
  function availableMs() {
    return Math.max(1, Math.min(2_147_483_647, Math.ceil(limits.seconds * 1000 - runningMs())));
  }
  return { tab, purposes, allows, sites, limit: sites.limit, project, preview, judge, obstacle, budget,
    internal, remote, run, extension, extend, transfer, report, availableMs, remainingMs, deadline: () => { timedOut = true; } };
}

export type ReadLedger = ReturnType<typeof createReadLedger>;
