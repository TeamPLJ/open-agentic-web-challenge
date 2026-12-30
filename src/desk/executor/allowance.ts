import type { Site } from "../../platform/common.ts";

// The owner of the debit (R08 or R09) supplies the live balance. Increasing
// the cap must never replace that owner or clear any spent approvals.
export function allowance(initial: number, balance: () => number, add: (amount: number) => void, restored = false) {
  let cap = initial;
  function extension() {
    if (restored || !Number.isSafeInteger(cap + initial) || initial <= 0 || balance() !== 0) return;
    const used = cap;
    return { used, amount: initial, approve() {
      if (used !== cap || balance() !== 0) return false;
      cap += initial;
      add(initial);
      return true;
    } };
  }
  return { remaining: balance, extension };
}

export type Allowance = ReturnType<typeof allowance>;

// A missing Retry-After provides no release time. Keep the hold until a
// user resumes it. The server remains authoritative on the next request.
export function siteLimits() {
  const holds = new Map<Site, Readonly<{ site: Site; until: number }>>();
  const listeners = new Set<(site: Site, blocked: boolean) => void>();
  let stopped = false;
  function notify(site: Site, blocked: boolean) {
    for (const listener of [...listeners]) {
      try { listener(site, blocked); } catch { /* A view cannot change the decision. */ }
    }
  }
  function limit(site: Site, until = 0) {
    if (stopped) return;
    holds.set(site, Object.freeze({ site, until: Math.max(holds.get(site)?.until ?? 0, until) }));
    notify(site, true);
  }
  function resume(item: Readonly<{ site: Site; until: number }>) {
    if (stopped || !item || holds.get(item.site) !== item || !(Date.now() >= item.until)) return false;
    holds.delete(item.site);
    notify(item.site, false);
    return true;
  }
  return { limit, resume, hold: (site: Site) => holds.get(site),
    allows: (site: Site) => !stopped && !holds.has(site),
    stop() {
      stopped = true;
      holds.clear();
      notify("SOCIAL", true);
      notify("VIDEO", true);
    },
    subscribe(listener: (site: Site, blocked: boolean) => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    } };
}
