export type Site = "SOCIAL" | "VIDEO";

/** One attempted report: the site it went to and its request number there. */
export type CaseRequest = { site: Site; requestId: string };

/** Everything a saved case file holds. */
export type CaseFile = { version: 1; caseId: string; requests: CaseRequest[] };

/** An entry of an attempted report. Its other fields (`code`, `revision`, ...) are dropped. */
export type AttemptedEntry = CaseRequest & { [field: string]: unknown };

/**
 * What `saveCaseFile` takes. It checks its input at run time and so accepts
 * `unknown`; this type and `RestoreInput` state the contract for callers.
 */
export type SaveInput = { caseId: string; entries: AttemptedEntry[] };

export type SaveResult = { file: CaseFile } | { state: "INVALID" };

/** What `restoreCaseFile` takes. */
export type RestoreInput = { file: CaseFile };

/** A reopened case: request numbers only, with no grant and no calls left. */
export type RestoredCase = {
  caseId: string;
  requests: CaseRequest[];
  active: false;
  remaining: 0;
  restored: true;
};

export type RestoreResult = RestoredCase | { state: "INVALID" };

const INVALID = { state: "INVALID" } as const;

/*
 * The readers below take each value from the input once and return a plain copy,
 * or `undefined` for what they cannot use.
 */

/** An object as JSON or a literal makes it, not an array or a class instance. */
function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  // The prototype of a plain object, also one of another realm, has none itself.
  return !Array.isArray(value) && (prototype === null || Object.getPrototypeOf(prototype) === null);
}

/** A plain record with these keys and no other, `__proto__` and symbol keys included. */
function hasOnlyKeys(value: unknown, keys: string[]): value is Record<string, unknown> {
  if (!isPlainRecord(value)) return false;
  const own = Reflect.ownKeys(value);
  return own.length === keys.length && keys.every((key) => own.includes(key));
}

/** A string with something besides whitespace. It is kept and compared untrimmed. */
function isFilled(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "";
}

/** The site and request number of one report. Its other fields are not looked at. */
function readRequest(value: unknown): CaseRequest | undefined {
  if (!isPlainRecord(value)) return undefined;
  const { site, requestId } = value;
  return (site === "SOCIAL" || site === "VIDEO") && isFilled(requestId) ? { site, requestId } : undefined;
}

/** At least one report, none broken and none twice. */
function readRequests(value: unknown, read: (item: unknown) => CaseRequest | undefined): CaseRequest[] | undefined {
  if (!Array.isArray(value)) return undefined;
  // Array.from turns holes into undefined, which `every` would otherwise skip.
  const requests = Array.from<unknown>(value).map(read);
  if (requests.length === 0 || !requests.every((item) => item !== undefined)) return undefined;
  const pairs = new Set(requests.map(({ site, requestId }) => JSON.stringify([site, requestId])));
  return pairs.size === requests.length ? requests : undefined;
}

/** `read`, with a getter that throws or a revoked proxy counted as unreadable input. */
function orInvalid<T>(read: () => T | undefined): T | typeof INVALID {
  try {
    return read() ?? INVALID;
  } catch {
    return INVALID;
  }
}

/**
 * Turns the attempted reports of a case into its case file. Every entry counts as
 * attempted, whatever its `code`, and one broken entry
 * refuses the whole save. Pure: it neither downloads nor stores anything.
 *
 * The caller's part:
 * - Save only when the user asks, and offer it only when there is an entry.
 * - When a response is lost, put that report in `entries` before offering to save.
 * - Make sure `entries` belong to this `caseId`. They are not compared with it.
 */
export function saveCaseFile(input: unknown): SaveResult {
  return orInvalid(() => {
    if (!isPlainRecord(input)) return undefined;
    const { caseId } = input;
    const requests = readRequests(input.entries, readRequest);
    return isFilled(caseId) && requests ? { file: { version: 1 as const, caseId, requests } } : undefined;
  });
}

/**
 * Reopens a case file for status lookup only. `active`, `remaining` and `restored`
 * are constants, never read from the input. Pure: it neither calls a tool nor
 * stores or sends anything. A file it cannot read whole, or that has a key or a
 * version it does not know, is INVALID.
 *
 * The caller's part:
 * - Open a file only when the D01 route is `RESTORE`.
 * - A restore is not proof of ownership. Do not use a pair as `attempts` until the
 *   server has confirmed that it belongs to the account signed in now.
 * - In the restored tab, approve and write nothing, and read only the status.
 * - For D05, pass the one chosen pair as one `sites` and one `requestIds` value.
 */
export function restoreCaseFile(input: unknown): RestoreResult {
  return orInvalid(() => {
    if (!hasOnlyKeys(input, ["file"])) return undefined;
    const { file } = input;
    if (!hasOnlyKeys(file, ["version", "caseId", "requests"]) || file.version !== 1) return undefined;
    const { caseId } = file;
    const requests = readRequests(file.requests, (item) =>
      hasOnlyKeys(item, ["site", "requestId"]) ? readRequest(item) : undefined,
    );
    if (!isFilled(caseId) || !requests) return undefined;
    return { caseId, requests, active: false as const, remaining: 0 as const, restored: true as const };
  });
}
