/**
 * R07-04 executor action binding: stores the original tool name per request,
 * passes the R07 result to R08 with that name, and blocks when the proposed
 * tool, args or candidate do not match what the request was created with.
 *
 * Seams (see the report for what is real and what is a stub):
 * - `SendPort` and `filterLookupRequest` come from R07 (merged).
 * - `recheckAndSend` is a STUB of R08: the real R08 is not on this branch.
 * - `current` supplies the R08 state for the recheck (R08 owns it in production).
 * - `publicRefs` is a membership list passed in by the caller (R05 seam).
 * - `permitted` is the consent the caller holds, passed through to R07 unchanged.
 *   It is never derived from the handle's own source.
 * - Candidate case/source matching is done here only as a comparison; the
 *   real check belongs to D06 and the tab check, which are not on this branch.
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

export type Target = { caseId: string; source: string; ref: string };

export type Handle = Readonly<{
  id: number;
  tool: string;
  caseId: string;
  source: string;
  args: Readonly<Record<string, string>>;
}>;

export type Proposal = {
  tool: string;
  args: Record<string, string>;
  candidate: Target | undefined;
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
  /** Receives rule names only. */
  log?: (rule: FilterRule | ExecutorRule) => void;
};

type Status = "open" | "in-flight" | "sent" | "blocked";

type Record_ = {
  handle: Handle;
  status: Status;
};

/**
 * STUB of R08's recheck and call. Compares the handoff with the current R08
 * state and calls the port only when all four checks agree.
 */
export function recheckAndSend(
  handoff: Handoff,
  current: Current,
  port: SendPort,
): "SENT" | "REFUSED" {
  if (current.tool !== handoff.tool) return "REFUSED";
  if (!sameTarget(current.target, handoff.target) || current.target.ref !== handoff.target.ref) {
    return "REFUSED";
  }
  if (current.delegation !== "active") return "REFUSED";
  if (current.budget < 1) return "REFUSED";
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
  }): Handle {
    const handle: Handle = Object.freeze({
      id: nextId++,
      tool: spec.tool,
      caseId: spec.caseId,
      source: spec.source,
      args: Object.freeze({ ...spec.args }),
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
    if (record === undefined) return stopResult();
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

    // Candidate: a case or source mismatch is not sent. publicRefs is a membership check only.
    if (proposal.candidate === undefined) return block(record, "candidate-missing");
    if (!sameTarget(proposal.candidate, handle)) {
      return block(record, "candidate-mismatch");
    }
    if (!proposal.publicRefs.includes(proposal.candidate.ref)) {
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
    const handoff: Handoff = {
      tool: handle.tool,
      target: { caseId: handle.caseId, source: handle.source, ref: proposal.candidate.ref },
      args: filtered,
    };
    const current = await deps.current(handoff);
    if (isBlocked(record)) return stopResult();

    if (recheckAndSend(handoff, current, deps.port) === "REFUSED") {
      return block(record, "r08-refused");
    }
    record.status = "sent";
    return { state: "SENT" };
  }

  return { request, dispatch };
}
