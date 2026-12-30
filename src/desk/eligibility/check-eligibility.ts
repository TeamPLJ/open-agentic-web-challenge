const HARM_TYPES = ["NCII", "SYNTHETIC", "IMPERSONATION"] as const;
export type HarmType = (typeof HARM_TYPES)[number];

export type Eligible = {
  caseId: string;
  type: HarmType;
  types: HarmType[];
  intimate: boolean | null;
  subject: "SELF_ADULT";
  region: "US";
  clue?: string;
};

/** `claim` is the statement as the victim gave it; D09 reads its fields. */
export type BoundStatement = {
  caseId: string;
  person: string;
  claim: Record<string, unknown>;
};

export type Guidance = { state: "GUIDANCE"; calls: 0 };

export type FaceDiscovery = Omit<Eligible, "type" | "intimate"> & {
  purpose: "FACE_DISCOVERY";
  type: null;
  intimate: null;
};

export type EligibilityResult = Eligible | BoundStatement | Guidance;

/**
 * The D02 test boundary. `input` is untrusted: a malformed field throws a
 * TypeError, while a well-formed but ineligible one gets GUIDANCE. It reads and
 * writes nothing, so a rejection cannot have reached anything external.
 */
export function checkEligibility(input: unknown): EligibilityResult {
  if (!isRecord(input)) throw inputError("expected an object");

  const { caseId, type, types, intimate, subject, region, clue, statement, person } = input;

  if (!isHarmType(type)) throw inputError("type must be NCII, SYNTHETIC or IMPERSONATION");
  if (!Array.isArray(types) || !types.every(isHarmType) || !types.includes(type)) {
    throw inputError("types must be a list of known types that includes type");
  }
  if (intimate !== true && intimate !== false && intimate !== null) {
    throw inputError("intimate must be true, false or null");
  }
  if (clue !== undefined && !isText(clue)) throw inputError("clue must be a non-empty string");

  const missingCaseId = caseId === undefined || caseId === null || caseId === "";
  if (!missingCaseId && typeof caseId !== "string") throw inputError("caseId must be a string");
  if (missingCaseId || subject !== "SELF_ADULT" || region !== "US") {
    return { state: "GUIDANCE", calls: 0 };
  }

  // The statement is only read once the request is eligible.
  if (statement !== undefined) return { caseId, ...readStatement(statement, person) };

  const eligible: Eligible = { caseId, type, types: [...types], intimate, subject, region };
  if (clue !== undefined) eligible.clue = clue;
  return eligible;
}

function readStatement(statement: unknown, person: unknown) {
  if (!isRecord(statement) || !isText(statement.id) || !Array.isArray(statement.targets)) {
    throw inputError("statement needs an id and a targets list");
  }
  if (!isText(person)) throw inputError("person is required with a statement");
  return { person, claim: structuredClone(statement) };
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** An object as JSON or a literal makes it, not a Map, a Date or another class instance. */
export function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  // The prototype of a plain object, also one of another realm, has none itself.
  return !Array.isArray(value) && (prototype === null || Object.getPrototypeOf(prototype) === null);
}

export function isText(value: unknown): value is string {
  return typeof value === "string" && value !== "";
}

/** A non-blank string with no surrounding space. */
export function isExactText(value: unknown): value is string {
  return isText(value) && value === value.trim();
}

export function isHarmType(value: unknown): value is HarmType {
  return (HARM_TYPES as readonly unknown[]).includes(value);
}

function inputError(reason: string): TypeError {
  return new TypeError(`Invalid input: ${reason}.`);
}

/** Discovery is deliberately unavailable to callers requiring a reportable type. */
export function checkInvestigation(input: unknown): EligibilityResult | FaceDiscovery {
  if (!isRecord(input)) throw inputError("expected an object");
  const { caseId, type, types, intimate, subject, region, clue, statement, person } = input;
  if (input.purpose === "UNSUPPORTED") return { state: "GUIDANCE", calls: 0 };
  if (input.purpose === "FACE_DISCOVERY") {
    if (type !== null || !Array.isArray(types) || types.length || intimate !== null || clue !== undefined)
      throw inputError("face discovery requires unknown harm and no clue");
    if (caseId !== undefined && caseId !== null && caseId !== "" && !isExactText(caseId))
      throw inputError("invalid case id");
    if (!caseId || subject !== "SELF_ADULT" || region !== "US")
      return { state: "GUIDANCE", calls: 0 };
    if (statement !== undefined) {
      const bound = readStatement(statement, person);
      if ((bound.claim.targets as unknown[]).length) throw inputError("unexpected targets");
      return { caseId, ...bound };
    }
    return { caseId, purpose: "FACE_DISCOVERY", type, types: [], intimate, subject, region };
  }
  return checkEligibility(input);
}
