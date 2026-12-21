/**
 * The same-tab auto-check window (D05 `sessionScope`). Every time value is a whole
 * number of seconds since the grant was issued.
 */
export type SessionScope = {
  /** Lookups still allowed. */
  remaining: number;
  /** The earliest time the next lookup is allowed. */
  nextAt: number;
  /** The time at which the auto-check ends. A lookup at or after this time is refused. */
  expires: number;
  /** Minimum gap between two allowed lookups. */
  interval: number;
  /** The session that the auto-check belongs to. */
  session: string;
  /** The account that granted the auto-check. A different current account ends it. */
  account: string;
};

/**
 * Whether an auto-check lookup is allowed right now. The check is pure: it reads
 * only its arguments. Anything malformed or unconfirmed is refused.
 */
export function autoLookupAllowed(
  scope: SessionScope,
  now: number,
  sameTab: boolean,
  session: string,
  account: string,
): boolean {
  const countsAndTimes = [scope.remaining, scope.nextAt, scope.expires, scope.interval, now];
  if (!countsAndTimes.every((value) => Number.isInteger(value))) return false;
  if (sameTab !== true) return false;
  if (typeof session !== "string" || session.trim() === "" || session !== scope.session) return false;
  if (typeof account !== "string" || account.trim() === "" || account !== scope.account) return false;
  if (now >= scope.expires) return false;
  if (scope.remaining <= 0) return false;
  if (now < scope.nextAt) return false;
  return true;
}

export type LookupRequest = {
  scope: SessionScope;
  now: number;
  sameTab: boolean;
  session: string;
  account: string;
};

export type LookupResult = {
  admitted: boolean;
  /** A new scope when admitted; the same values when refused. Never mutates the input. */
  scope: SessionScope;
};

/**
 * Admits one auto-check lookup. When admitted, one remaining lookup is used up and
 * the next allowed time becomes "this lookup time + interval". Pure: it returns the
 * new scope and does not store it.
 */
export function admitLookup({ scope, now, sameTab, session, account }: LookupRequest): LookupResult {
  if (!autoLookupAllowed(scope, now, sameTab, session, account)) {
    return { admitted: false, scope: { ...scope } };
  }
  return {
    admitted: true,
    scope: { ...scope, remaining: scope.remaining - 1, nextAt: now + scope.interval },
  };
}
