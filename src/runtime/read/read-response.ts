// Response reflection for public lookups (R08 ticket 05).
// Pure: no storage writes, no console output, no remote calls.

// The fields that identify one lookup. A response must match the request on every one.
export type ReadTrace = {
  action: string;
  caseId: string;
  site: string;
  source: string;
  alias?: string;
  requestId?: string;
  attemptId?: string;
  candidateRef?: string;
  service?: string;
  postId?: string;
  version: string;
  grant: string;
};

export type ReadResponse = ReadTrace & { body: unknown };

// Current consent state for the tab. null when the grant can no longer be found.
export type CurrentGrant = { grant: string; active: boolean } | null;

// Spend state. Spend is never refunded on discard, so it is passed through unchanged.
export type SpendState = { remaining: number; spent: string[] };

export type StoredResult = ReadTrace & { body: unknown };

export type ReflectResult =
  | ({ state: "ACCEPTED"; stored: true } & SpendState)
  | ({ state: "DISCARDED"; stored: false } & SpendState);

// Tab-local memory of accepted public results, keyed per case.
export type ReadMemory = {
  add(entry: StoredResult): void;
  find(query: ReadTrace): StoredResult[];
};

const TRACE_FIELDS: Array<keyof ReadTrace> = [
  "action",
  "caseId",
  "site",
  "source",
  "alias",
  "requestId",
  "attemptId",
  "candidateRef",
  "service",
  "postId",
  "version",
  "grant",
];

export function readKey(trace: ReadTrace): string {
  return JSON.stringify(TRACE_FIELDS.map(field => trace[field] ?? null));
}

function matchesTrace(request: ReadTrace, response: ReadTrace): boolean {
  return TRACE_FIELDS.every((field) => request[field] === response[field]);
}

export function reflectResponse(
  request: ReadTrace,
  response: ReadResponse,
  current: CurrentGrant,
  memory: ReadMemory,
  spend: SpendState,
): ReflectResult {
  const remaining = spend.remaining;
  const spent = [...spend.spent];
  if (current === null || !current.active || current.grant !== request.grant || !matchesTrace(request, response)) {
    return { state: "DISCARDED", stored: false, remaining, spent };
  }
  memory.add({ ...request, body: response.body });
  return { state: "ACCEPTED", stored: true, remaining, spent };
}

export function createReadMemory(): ReadMemory {
  const entries = new Map<string, StoredResult>();
  return {
    add(entry) {
      entries.set(readKey(entry), { ...entry });
    },
    find(query) {
      const hit = entries.get(readKey(query));
      return hit === undefined ? [] : [{ ...hit }];
    },
  };
}
