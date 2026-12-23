// Consent withdrawal for public lookups (R08 ticket 08).
// Tab memory only: no storage writes, no console output.
import { checkBeforeSend, createReadTab, type ReadInput, type ReadTab } from "./read-check.ts";
import { reflectResponse, type ReadResponse, type ReadTrace, type StoredResult, type ReadMemory } from "./read-response.ts";

export type WithdrawTab = {
  // Spend history. Kept on withdrawal: spend is never refunded.
  quota: ReadTab;
  // Accepted public results. Removed per grant on withdrawal.
  results: ReadMemory & { removeGrant(grant: string): number };
  // Evidence derived from accepted results. Removed per grant on withdrawal.
  evidence: Array<StoredResult & { derivedFrom: string }>;
  // Sends that went out and have not settled yet.
  inflight: Map<number, { grant: string }>;
  // Grants withdrawn in this tab.
  withdrawn: Set<string>;
  // One entry per cancel attempt made for an in-flight send.
  cancels: Array<{ grant: string; token: number; ok: boolean }>;
  nextToken: number;
};

export type WithdrawDeps = {
  callRemote: (action: string, args: Record<string, unknown>) => Promise<unknown>;
  // Cancel attempt for an in-flight send. Optional; failures are recorded, not rethrown.
  cancelRemote?: (token: number) => Promise<unknown>;
};

export type WithdrawStopped = { state: "STOP"; calls: 0 };
export type WithdrawHeld = { state: "HOLD"; calls: 0 };
export type WithdrawAccepted = { state: "ACCEPTED"; stored: true; calls: 1; remaining: number; spent: string[] };
export type WithdrawDiscarded = { state: "DISCARDED"; stored: false; calls: 1; remaining: number; spent: string[] };
export type WithdrawFailed = { state: "FAILED"; calls: 1; remaining: number; spent: string[] };
export type WithdrawResult = WithdrawStopped | WithdrawHeld | WithdrawAccepted | WithdrawDiscarded | WithdrawFailed;

export type WithdrawalResult = {
  withdrawn: true;
  cancelAttempts: number;
  cancelled: number;
  removed: number;
};

const TRACE_FIELDS: Array<keyof ReadTrace> = [
  "action",
  "caseId",
  "site",
  "source",
  "service",
  "postId",
  "version",
  "grant",
];

function keyOf(trace: ReadTrace): string {
  return JSON.stringify(TRACE_FIELDS.map((field) => trace[field] ?? null));
}

function createTabResults(): WithdrawTab["results"] {
  const entries = new Map<string, StoredResult>();
  return {
    add(entry) {
      entries.set(keyOf(entry), { ...entry });
    },
    find(query) {
      const hit = entries.get(keyOf(query));
      return hit === undefined ? [] : [{ ...hit }];
    },
    removeGrant(grant) {
      let removed = 0;
      for (const [key, entry] of entries) {
        if (entry.grant === grant) {
          entries.delete(key);
          removed += 1;
        }
      }
      return removed;
    },
  };
}

export function createWithdrawTab(remaining: number): WithdrawTab {
  return {
    quota: createReadTab(remaining),
    results: createTabResults(),
    evidence: [],
    inflight: new Map(),
    withdrawn: new Set(),
    cancels: [],
    nextToken: 0,
  };
}

// Records evidence derived from an accepted result. Withdrawal of its grant removes it.
export function addEvidence(tab: WithdrawTab, entry: StoredResult): void {
  tab.evidence.push({ ...entry, derivedFrom: entry.grant });
}

// Withdraws one grant. Results and evidence of that grant are removed; spend is kept.
// Unsettled sends of that grant get one cancel attempt each. Cancel outcome never changes spend or discard rules.
export async function withdrawGrant(tab: WithdrawTab, grant: string, deps: { cancelRemote?: WithdrawDeps["cancelRemote"] }): Promise<WithdrawalResult> {
  if (tab.withdrawn.has(grant)) return { withdrawn: true, cancelAttempts: 0, cancelled: 0, removed: 0 };
  tab.withdrawn.add(grant);

  const removedResults = tab.results.removeGrant(grant);
  const before = tab.evidence.length;
  tab.evidence = tab.evidence.filter((item) => item.derivedFrom !== grant);
  const removed = removedResults + (before - tab.evidence.length);

  const pending = [...tab.inflight.entries()].filter(([, sent]) => sent.grant === grant).map(([token]) => token);
  let cancelled = 0;
  for (const token of pending) {
    let ok = false;
    if (deps.cancelRemote !== undefined) {
      try {
        await deps.cancelRemote(token);
        ok = true;
      } catch {
        ok = false;
      }
    }
    tab.cancels.push({ grant, token, ok });
    if (ok) cancelled += 1;
  }
  return { withdrawn: true, cancelAttempts: pending.length, cancelled, removed };
}

// One public lookup with withdrawal handling. Checks and the spend happen synchronously, before any await.
export async function runWithdrawableRead(
  input: ReadInput,
  tab: WithdrawTab,
  deps: WithdrawDeps,
  trace: ReadTrace,
): Promise<WithdrawResult> {
  const grant = input.grantRecord?.grant;
  if (grant === undefined || tab.withdrawn.has(grant)) return { state: "STOP", calls: 0 };
  if (!checkBeforeSend({ ...input, remaining: 1 })) return { state: "STOP", calls: 0 };

  if (tab.quota.remaining < 1) return { state: "HOLD", calls: 0 };
  if (tab.quota.attempts.includes(grant)) return { state: "STOP", calls: 0 };
  tab.quota.remaining -= 1;
  tab.quota.attempts.push(grant);

  const token = ++tab.nextToken;
  tab.inflight.set(token, { grant });
  let response: unknown;
  try {
    response = await deps.callRemote(input.action, input.args);
  } catch {
    tab.inflight.delete(token);
    return { state: "FAILED", calls: 1, remaining: tab.quota.remaining, spent: [...tab.quota.attempts] };
  }
  tab.inflight.delete(token);

  // A missing or non-object response cannot match the request: discard it, keep the spend, store nothing.
  if (typeof response !== "object" || response === null) {
    return { state: "DISCARDED", stored: false, calls: 1, remaining: tab.quota.remaining, spent: [...tab.quota.attempts] };
  }

  // Re-check the grant at reflection time: withdrawal after send wins, even if the grant was re-consented.
  const current = { grant, active: !tab.withdrawn.has(grant) };
  const verdict = reflectResponse(
    trace,
    response as ReadResponse,
    current,
    tab.results,
    { remaining: tab.quota.remaining, spent: [...tab.quota.attempts] },
  );
  if (verdict.state === "ACCEPTED") {
    return { state: "ACCEPTED", stored: true, calls: 1, remaining: verdict.remaining, spent: verdict.spent };
  }
  return { state: "DISCARDED", stored: false, calls: 1, remaining: verdict.remaining, spent: verdict.spent };
}
