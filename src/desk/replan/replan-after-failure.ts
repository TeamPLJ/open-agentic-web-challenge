/** What D07 receives after a failed lookup or report. */
export interface ReplanInput {
  code: string;
  remaining: number;
  /** Sources that may be used now, in the order they are preferred. */
  allowed: string[];
  tried: string[];
  /** The proposed source. Older fixed inputs have no separate selection. */
  selected?: string;
}

export type ReplanResult =
  | { state: "REPLAN"; site: string }
  | { state: "STOP"; calls: 0 }
  | { state: "LOOKUP_ONLY"; write: false };

/** The lookup failures another source may answer. Any other code stops. */
const REPLANNABLE_CODES = ["DENIED", "UNSUPPORTED", "EMPTY", "LOOKUP_FAILED"];

function stop(): ReplanResult {
  return { state: "STOP", calls: 0 };
}

function isStringList(value: unknown): boolean {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

/** The input comes from other modules at run time, so its types are not taken on trust. */
function isWellFormed(input: Readonly<ReplanInput>): boolean {
  return (
    typeof input === "object" &&
    input !== null &&
    typeof input.code === "string" &&
    Number.isInteger(input.remaining) &&
    isStringList(input.allowed) &&
    isStringList(input.tried)
  );
}

/**
 * Chooses another source after a failure, or closes. Pure: it neither calls a tool,
 * spends `remaining`, nor records `tried`.
 */
export function replanAfterFailure(input: Readonly<ReplanInput>): ReplanResult {
  // First, so that nothing else can turn an unknown outcome back into a write.
  if (input?.code === "UNKNOWN_OUTCOME") return { state: "LOOKUP_ONLY", write: false };
  if (!isWellFormed(input)) return stop();
  if (!REPLANNABLE_CODES.includes(input.code)) return stop();
  if (input.remaining <= 0) return stop();
  if (input.selected !== undefined && typeof input.selected !== "string") return stop();
  const site = input.allowed.find(source =>
    (input.selected === undefined || input.selected === source) && !input.tried.includes(source));
  return site === undefined ? stop() : { state: "REPLAN", site };
}
