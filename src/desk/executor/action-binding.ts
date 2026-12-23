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
 * - Candidate case/source matching is done here only as a comparison; the
 *   real check belongs to D06 and the tab check, which are not on this branch.
 *
 * Rules: a block (STOP) always makes zero port calls. A blocked or already
 * sent request is never sent again from the same handle; a retry is a new request.
 */

import {
  filterLookupRequest,
  TOOL_DEFINITIONS,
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

export type Outcome = { state: "SENT" } | { state: "STOP"; calls: 0 };

export type ExecutorDeps = {
  port: SendPort;
  current: (handoff: Handoff) => Current | Promise<Current>;
  /** Receives rule names only. */
  log?: (rule: string) => void;
};

type Record_ = {
  handle: Handle;
  blocked: boolean;
  sent: boolean;
};

const STOP: Outcome = { state: "STOP", calls: 0 };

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
  if (
    current.target.caseId !== handoff.target.caseId ||
    current.target.source !== handoff.target.source ||
    current.target.ref !== handoff.target.ref
  ) {
    return "REFUSED";
  }
  if (current.delegation !== "active") return "REFUSED";
  if (current.budget < 1) return "REFUSED";
  port.send(handoff.tool, handoff.args);
  return "SENT";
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
    records.set(handle.id, { handle, blocked: false, sent: false });
    return handle;
  }

  const log = (rule: string) => deps.log?.(rule);

  function block(record: Record_, rule: string): Outcome {
    record.blocked = true;
    log(rule);
    return STOP;
  }

  /** The other live request whose stored tool and args equal the proposal. */
  function crossMatch(self: Record_, proposal: Proposal): Record_ | undefined {
    for (const other of records.values()) {
      if (other === self || other.blocked || other.sent) continue;
      if (other.handle.tool === proposal.tool && sameArgs(other.handle.args, proposal.args)) {
        return other;
      }
    }
    return undefined;
  }

  async function dispatch(handle: Handle, proposal: Proposal): Promise<Outcome> {
    const record = records.get(handle.id);
    if (record === undefined) return STOP;
    // Blocked and sent requests are never sent again from this handle.
    if (record.blocked) return STOP;
    if (record.sent) return STOP;

    // Binding: the proposed tool and args must be the stored ones.
    if (proposal.tool !== handle.tool || !sameArgs(proposal.args, handle.args)) {
      const other = crossMatch(record, proposal);
      if (other !== undefined) {
        // Args or tools were swapped between two requests: block both.
        other.blocked = true;
        return block(record, "binding-swap");
      }
      return block(record, proposal.tool !== handle.tool ? "tool-mismatch" : "args-mismatch");
    }

    // Candidate: a case or source mismatch is not sent. publicRefs is a membership check only.
    if (proposal.candidate === undefined) return block(record, "candidate-missing");
    if (proposal.candidate.caseId !== handle.caseId || proposal.candidate.source !== handle.source) {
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
        permitted: handle.source,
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
      record.blocked = true;
      return STOP;
    }

    // Handoff to R08, which rechecks just before the call. A swap detected
    // while awaiting also blocks this request.
    const handoff: Handoff = {
      tool: handle.tool,
      target: { caseId: handle.caseId, source: handle.source, ref: proposal.candidate.ref },
      args: filtered,
    };
    const current = await deps.current(handoff);
    if (record.blocked) return STOP;

    if (recheckAndSend(handoff, current, deps.port) === "REFUSED") {
      return block(record, "r08-refused");
    }
    record.sent = true;
    return { state: "SENT" };
  }

  return { request, dispatch };
}
