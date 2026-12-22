import { isVersion } from "../candidates/dedup-candidate.ts";
import { isHarmType, type HarmType } from "../eligibility/check-eligibility.ts";

export type Answer = string | boolean;

/** One post, the reason chosen for it, its question list and the confirmed answers. */
export type QuestionTarget = {
  caseId: string;
  person: string;
  purpose: string;
  facts: string;
  type: HarmType;
  /** `service/postId` */
  target: string;
  /** Fields whose answer is shared between targets of the same group. */
  common: string[];
  /** Fields confirmed for this target alone. */
  local: string[];
  answers: Record<string, Answer>;
  evidenceVersion?: number;
  version?: number;
};

/** `[facts, evidenceVersion, version]` */
export type Evidence = [facts: string, evidenceVersion: number, version: number];

export type SharedTarget = {
  target: string;
  type: HarmType;
  answers: Record<string, Answer>;
  missing: string[];
  answerVersion: number;
  evidence?: Evidence;
};

/** What the caller kept from the last result for one target. `target` may be left out. */
export type PreviousRecord = Omit<SharedTarget, "target"> & Partial<Pick<SharedTarget, "target">>;

type ShareInput = {
  targets: QuestionTarget[];
  /** Keyed by `target`. */
  previous?: Record<string, PreviousRecord>;
};

/** One thing to ask, and the targets its answer is used for. */
export type Question = { field: string; targets: string[] };

export type ShareResult =
  | { targets: SharedTarget[]; questions: Question[]; blocked?: string[] }
  | { state: "CONFLICT"; field: string }
  | { state: "HOLD" };

const HOLD = { state: "HOLD" } as const;

/*
 * The readers below take each value from the input once and return a plain copy,
 * or `undefined` for what they cannot use. Only the copy is worked on afterwards.
 */

/** An object as JSON or a literal makes it, not a Map, a Date or another class instance. */
export function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  // The prototype of a plain object, also one of another realm, has none itself.
  return !Array.isArray(value) && (prototype === null || Object.getPrototypeOf(prototype) === null);
}

/** A string with something besides whitespace. It is kept and compared untrimmed. */
export function isFilled(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "";
}

/** An array of names. Array.from turns holes into undefined, which `every` would otherwise skip. */
function readNames(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const names = Array.from<unknown>(value);
  return names.every(isFilled) ? names : undefined;
}

/** Strings and booleans. A field left `undefined` is one without an answer. */
function readAnswers(value: unknown): Record<string, Answer> | undefined {
  if (!isPlainRecord(value)) return undefined;
  const entries = Object.entries(value);
  if (!entries.every(([, it]) => ["string", "boolean", "undefined"].includes(typeof it))) return undefined;
  return Object.fromEntries(entries) as Record<string, Answer>;
}

function readTarget(value: unknown): QuestionTarget | undefined {
  if (!isPlainRecord(value)) return undefined;
  const { caseId, person, purpose, facts, type, target, evidenceVersion, version } = value;
  if (!isFilled(caseId) || !isFilled(person) || !isFilled(purpose) || !isFilled(facts)) return undefined;
  if (!isFilled(target) || !isHarmType(type)) return undefined;
  const common = readNames(value.common);
  const local = readNames(value.local);
  const answers = readAnswers(value.answers);
  if (!common || !local || !answers) return undefined;
  // A question list names each field once, whether it is `common` or `local`.
  if (new Set([...common, ...local]).size < common.length + local.length) return undefined;
  const item: QuestionTarget = { caseId, person, purpose, facts, type, target, common, local, answers };
  // Both versions come from the same evidence, so one without the other cannot be read.
  if (evidenceVersion === undefined && version === undefined) return item;
  return isVersion(evidenceVersion) && isVersion(version) ? { ...item, evidenceVersion, version } : undefined;
}

function readEvidence(value: unknown): Evidence | undefined {
  if (!Array.isArray(value) || value.length !== 3) return undefined;
  const [facts, evidenceVersion, version] = value;
  return isFilled(facts) && isVersion(evidenceVersion) && isVersion(version)
    ? [facts, evidenceVersion, version]
    : undefined;
}

/** A record kept for `name` that the next version can be counted from. */
function readRecord(name: string, value: unknown): PreviousRecord | undefined {
  if (!isPlainRecord(value)) return undefined;
  const { type, answerVersion, target } = value;
  const answers = readAnswers(value.answers);
  const missing = readNames(value.missing);
  if (!isHarmType(type) || !answers || !missing || !isVersion(answerVersion)) return undefined;
  if (target !== undefined && target !== name) return undefined;
  const record: PreviousRecord = { type, answers, missing, answerVersion };
  const given = value.evidence;
  if (given === undefined) return record;
  const evidence = readEvidence(given);
  return evidence && { ...record, evidence };
}

/** The records of the targets in the input. No other record is looked at. */
function readPrevious(previous: unknown, targets: QuestionTarget[]): Map<string, PreviousRecord> | undefined {
  const records = new Map<string, PreviousRecord>();
  if (previous === undefined) return records;
  if (!isPlainRecord(previous)) return undefined;
  for (const { target } of targets) {
    // Its own records only, never a member every object has, such as `constructor`.
    if (!Object.hasOwn(previous, target)) continue;
    const record = readRecord(target, previous[target]);
    if (!record) return undefined;
    records.set(target, record);
  }
  return records;
}

/** A copy of the input, or `undefined` if any part of it cannot be read. */
function readInput(input: unknown) {
  try {
    if (!isPlainRecord(input)) return undefined;
    const given = input.targets;
    if (!Array.isArray(given)) return undefined;
    const targets = Array.from<unknown>(given).map(readTarget);
    if (!targets.every((item) => item !== undefined)) return undefined;
    const previous = readPrevious(input.previous, targets);
    return previous && { targets, previous };
  } catch {
    // A getter that throws, or a revoked proxy.
    return undefined;
  }
}

/** Targets with equal keys may share the answers of their `common` fields. */
function groupKey({ caseId, person, purpose, facts, evidenceVersion, type }: QuestionTarget): string {
  return JSON.stringify([caseId, person, purpose, facts, evidenceVersion ?? null, type]);
}

/** The answer a target brought for a field. A blank string is no answer. */
function ownAnswer({ answers }: QuestionTarget, field: string): Answer | undefined {
  const value = Object.hasOwn(answers, field) ? answers[field] : undefined;
  return typeof value === "string" && !isFilled(value) ? undefined : value;
}

/**
 * For each group, the answers its targets brought for their `common` fields. A
 * group whose raw values differ is a conflict. `conflicts` maps such a group to a
 * field that differs, in the order the input shows them.
 */
function collectShared(targets: QuestionTarget[]) {
  const groups = new Map<string, Map<string, Answer>>();
  const conflicts = new Map<string, string>();
  for (const item of targets) {
    const key = groupKey(item);
    const shared = groups.get(key) ?? new Map<string, Answer>();
    groups.set(key, shared);
    for (const name of item.common) {
      const value = ownAnswer(item, name);
      if (value === undefined) continue;
      if (shared.has(name) && shared.get(name) !== value && !conflicts.has(key)) conflicts.set(key, name);
      shared.set(name, value);
    }
  }
  return { groups, conflicts };
}

/** What an approval rests on, written so that the order of fields does not matter. */
function approvalKey({ type, answers, missing, evidence }: Omit<SharedTarget, "target" | "answerVersion">): string {
  const sortedAnswers = Object.entries(answers).sort(([a], [b]) => (a < b ? -1 : 1));
  return JSON.stringify([type, sortedAnswers, [...missing].sort(), evidence ?? null]);
}

/** 1 without a previous record, one more than before when something changed. It never goes down. */
function nextVersion(result: Omit<SharedTarget, "answerVersion">, before?: PreviousRecord): number {
  if (!before) return 1;
  return before.answerVersion + (approvalKey(before) === approvalKey(result) ? 0 : 1);
}

/** The answers and gaps of one target, in the order of its question list. */
function shareTarget(item: QuestionTarget, shared: Map<string, Answer>, before?: PreviousRecord): SharedTarget {
  const answers: [string, Answer][] = [];
  const missing: string[] = [];
  for (const field of [...item.common, ...item.local]) {
    const value = item.common.includes(field) ? shared.get(field) : ownAnswer(item, field);
    if (value === undefined) missing.push(field);
    else answers.push([field, value]);
  }
  // fromEntries defines own properties, so a field named `__proto__` stays a field.
  const { target, type, facts, evidenceVersion, version } = item;
  const result: Omit<SharedTarget, "answerVersion"> = { target, type, answers: Object.fromEntries(answers), missing };
  if (evidenceVersion !== undefined && version !== undefined) result.evidence = [facts, evidenceVersion, version];
  return { ...result, answerVersion: nextVersion(result, before) };
}

/** One entry for each missing `common` field of a group, and one for each missing `local` field. */
function askQuestions(rows: [QuestionTarget, SharedTarget][]): Question[] {
  const questions: Question[] = [];
  const sharedQuestions = new Map<string, Question>();
  for (const [item, { target, missing }] of rows) {
    for (const field of missing) {
      const key = item.common.includes(field) ? JSON.stringify([groupKey(item), field]) : undefined;
      const asked = key === undefined ? undefined : sharedQuestions.get(key);
      if (asked) {
        asked.targets.push(target);
        continue;
      }
      const question = { field, targets: [target] };
      questions.push(question);
      if (key !== undefined) sharedQuestions.set(key, question);
    }
  }
  return questions;
}

/**
 * Shares confirmed answers between targets and lists what is still to ask. Pure:
 * it neither calls a tool nor stores or sends anything. Input it cannot read is
 * HOLD, and so is a broken record, so that a version never starts again at 1.
 *
 * The caller's part:
 * - Add to each D10 draft target `target` (`service/postId`), the `common` and
 *   `local` of the platform form, and `answers`.
 * - Put only confirmed values into `answers`. Where a value came from cannot be
 *   seen here, so leave out a time nobody confirmed.
 * - Keep `previous` for one case and person, and replace only the entries of the
 *   targets in the output. Store each output row whole (`type`, `answers`,
 *   `missing`, `answerVersion`): a trimmed entry is HOLD. A change of `purpose`
 *   cannot be seen from it.
 * - For a target that is `blocked`, or in a call that gave CONFLICT or HOLD, keep
 *   its record but use no approval already given for it.
 * - A change of evidence that does not move `evidenceVersion` voids an approval
 *   as D10 says.
 * - Answers and results stay in the tab: discard them, `previous` too, on
 *   withdrawal or at the end of the case.
 */
export function shareAnswers(input: unknown): ShareResult {
  // Every HOLD is decided before a duplicate target and an answer conflict.
  const read = readInput(input);
  if (!read) return HOLD;
  const { targets, previous } = read;
  // Nothing is shared across cases or persons.
  const [first] = targets;
  if (targets.some((item) => item.caseId !== first!.caseId || item.person !== first!.person)) {
    return HOLD;
  }
  // One post takes one reason at a time.
  if (new Set(targets.map((item) => item.target)).size < targets.length) return { state: "CONFLICT", field: "target" };
  const { groups, conflicts } = collectShared(targets);
  const open: QuestionTarget[] = [];
  const blocked: string[] = [];
  for (const item of targets) {
    if (conflicts.has(groupKey(item))) blocked.push(item.target);
    else open.push(item);
  }
  const [field] = conflicts.values();
  if (field !== undefined && open.length === 0) return { state: "CONFLICT", field };
  const rows = open.map((item): [QuestionTarget, SharedTarget] => [
    item,
    shareTarget(item, groups.get(groupKey(item))!, previous.get(item.target)),
  ]);
  return {
    targets: rows.map(([, result]) => result),
    questions: askQuestions(rows),
    ...(blocked.length > 0 && { blocked }),
  };
}
