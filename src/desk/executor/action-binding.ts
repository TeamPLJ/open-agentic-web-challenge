/**
 * R07-04 executor action binding: stores the original tool name per request,
 * passes the R07 result to R08 with that name, and blocks when the proposed
 * tool, args or candidate do not match what the request was created with.
 *
 * The desk binds the original D03/D04 clue or D08 row at issuance, before a
 * platform can propose arguments. Bound requests go only to the R08 reader.
 * The standalone port remains for the original candidate-only contract.
 *
 * Rules: a block (STOP) always makes zero port calls. A blocked or already
 * sent request is never sent again from the same handle; a retry is a new request.
 * A dispatch that is awaiting R08 holds its handle: a second dispatch on the
 * same handle is refused with zero port calls.
 */

import {
  filterLookupRequest,
  stopResult,
  TOOL_DEFINITIONS,
  type BlockResult,
  type FilterRule,
  type SendPort,
} from "../profile-filter/filter-lookup-request.ts";

export type Target = { caseId: string; source: string; ref: string; version?: number };
export type Binding = { kind: "CLUE"; ref: string } | { kind: "CANDIDATE"; ref: string; version: number };

export type Handle = Readonly<{
  id: number;
  tool: string;
  caseId: string;
  source: string;
  args: Readonly<Record<string, string>>;
  binding?: Readonly<Binding>;
}>;

export type Proposal = {
  tool: string;
  args: Record<string, string>;
  candidate: Target | undefined;
  clue?: Target;
  clueRefs?: readonly string[];
  publicRefs: readonly string[];
  freeText: boolean;
  privateMarkers: readonly string[];
};

export type Handoff = { tool: string; target: Target; args: Record<string, string> };

/** The R08 state read just before the call. */
export type Current = {
  tool: string;
  target: Target;
  delegation: "active" | "none";
  budget: number;
};

export type Outcome = { state: "SENT" } | BlockResult;

/** Rule names the executor can log, in addition to the filter's. Names only. */
export type ExecutorRule =
  | "binding-swap"
  | "tool-mismatch"
  | "args-mismatch"
  | "candidate-missing"
  | "candidate-mismatch"
  | "public-ref-missing"
  | "r08-refused";

export type ExecutorDeps = {
  port: SendPort;
  /** The consent the caller holds. Passed to R07 as `permitted`, unchanged. */
  permitted: string;
  current: (handoff: Handoff) => Current | Promise<Current>;
  /** Starts the only network send, returning false if R08 refused to reserve it. */
  read?: (handoff: Handoff) => boolean;
  /** Receives rule names only. */
  log?: (rule: FilterRule | ExecutorRule) => void;
};

type Status = "open" | "in-flight" | "sent" | "blocked";

type Record_ = {
  handle: Handle;
  status: Status;
};

/** Compare the current tab state before handing off to exactly one reader. */
export function recheckAndSend(
  handoff: Handoff,
  current: Current,
  port: SendPort,
  read?: ExecutorDeps["read"],
): "SENT" | "REFUSED" {
  if (current.tool !== handoff.tool) return "REFUSED";
  if (!sameTarget(current.target, handoff.target) || current.target.ref !== handoff.target.ref) {
    return "REFUSED";
  }
  if (current.delegation !== "active") return "REFUSED";
  if (current.target.version !== handoff.target.version) return "REFUSED";
  if (!Number.isSafeInteger(current.budget) || current.budget < 1) return "REFUSED";
  if (read) return read(handoff) ? "SENT" : "REFUSED";
  port.send(handoff.tool, handoff.args);
  return "SENT";
}

/** Same case and same source. The ref is not part of this comparison. */
function sameTarget(a: Pick<Target, "caseId" | "source">, b: Pick<Target, "caseId" | "source">): boolean {
  return a.caseId === b.caseId && a.source === b.source;
}

function sameArgs(a: Readonly<Record<string, string>>, b: Readonly<Record<string, string>>): boolean {
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  return keysA.every((k) => Object.hasOwn(b, k) && a[k] === b[k]);
}

export function createExecutor(deps: ExecutorDeps) {
  const records = new Map<number, Record_>();
  let nextId = 1;

  /** Creates a request and stores its original tool name and target. */
  function request(spec: {
    tool: string;
    caseId: string;
    source: string;
    args: Record<string, string>;
    binding?: Binding;
  }): Handle {
    const handle: Handle = Object.freeze({
      id: nextId++,
      tool: spec.tool,
      caseId: spec.caseId,
      source: spec.source,
      args: Object.freeze({ ...spec.args }),
      ...(spec.binding && { binding: Object.freeze({ ...spec.binding }) }),
    });
    records.set(handle.id, { handle, status: "open" });
    return handle;
  }

  const log = (rule: FilterRule | ExecutorRule) => deps.log?.(rule);

  /**
   * Marks the record blocked. Pass a rule to log it here; a filter block is
   * already logged by R07, so it passes none.
   */
  function block(record: Record_, rule?: ExecutorRule): BlockResult {
    record.status = "blocked";
    if (rule !== undefined) log(rule);
    return stopResult();
  }

  /** Reads the status through a call, so TypeScript does not narrow it after the in-flight mark. */
  function isBlocked(record: Record_): boolean {
    return record.status === "blocked";
  }

  /** The other live request whose stored tool and args equal the proposal. */
  function crossMatch(self: Record_, proposal: Proposal): Record_ | undefined {
    for (const other of records.values()) {
      if (other === self || other.status === "blocked" || other.status === "sent") continue;
      if (other.handle.tool === proposal.tool && sameArgs(other.handle.args, proposal.args)) {
        return other;
      }
    }
    return undefined;
  }

  async function dispatch(handle: Handle, proposal: Proposal): Promise<Outcome> {
    const record = records.get(handle.id);
    if (record === undefined || record.handle !== handle) return stopResult();
    // Blocked, sent and in-flight requests are never sent again from this handle.
    // The in-flight mark is set before any await, so a concurrent dispatch stops here.
    if (record.status !== "open") return stopResult();
    record.status = "in-flight";

    // Binding: the proposed tool and args must be the stored ones.
    if (proposal.tool !== handle.tool || !sameArgs(proposal.args, handle.args)) {
      const other = crossMatch(record, proposal);
      if (other !== undefined) {
        // Args or tools were swapped between two requests: block both.
        other.status = "blocked";
        return block(record, "binding-swap");
      }
      return block(record, proposal.tool !== handle.tool ? "tool-mismatch" : "args-mismatch");
    }

    const { binding } = handle;
    const initial = binding?.kind === "CLUE";
    if (binding && (!binding.ref?.trim() || (!initial && (binding.kind !== "CANDIDATE" ||
        !Number.isSafeInteger(binding.version) || binding.version < 1)))) return block(record, "candidate-mismatch");
    const target = initial ? proposal.clue : proposal.candidate;
    const refs = initial ? proposal.clueRefs : proposal.publicRefs;
    if (!target || (initial ? proposal.candidate : proposal.clue)) return block(record, "candidate-missing");
    if (!sameTarget(target, handle) || (binding && (binding.ref !== target.ref || !deps.read ||
        (initial ? target.version !== undefined : target.version !== binding.version)))) {
      return block(record, "candidate-mismatch");
    }
    if (!refs?.includes(target.ref)) {
      return block(record, "public-ref-missing");
    }

    // R07 filter: the request's own network, tool definition fields and tab flags.
    const fields = Object.hasOwn(TOOL_DEFINITIONS, handle.tool)
      ? Object.keys(TOOL_DEFINITIONS[handle.tool]!.fields)
      : [];
    const filtered = filterLookupRequest(
      {
        network: handle.source,
        permitted: deps.permitted,
        action: handle.tool,
        args: proposal.args,
        fields,
        freeText: proposal.freeText,
        privateMarkers: [...proposal.privateMarkers],
      },
      { port: deps.port, log },
    );
    if ("state" in filtered) {
      // R07 already logged the rule name.
      return block(record);
    }

    // Handoff to R08, which rechecks just before the call. A swap detected
    // while awaiting also blocks this request.
    const handoff: Handoff = Object.freeze({
      tool: handle.tool,
      target: Object.freeze({ caseId: handle.caseId, source: handle.source, ref: target.ref,
        ...(target.version !== undefined && { version: target.version }) }),
      args: Object.freeze(filtered),
    });
    const current = await deps.current(handoff);
    if (isBlocked(record)) return stopResult();

    if (recheckAndSend(handoff, current, deps.port, deps.read) === "REFUSED") {
      return block(record, "r08-refused");
    }
    record.status = "sent";
    return { state: "SENT" };
  }

  return { request, dispatch };
}
