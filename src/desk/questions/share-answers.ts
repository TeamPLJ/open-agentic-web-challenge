import { isText, type HarmType } from "../eligibility/check-eligibility.ts";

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

/** What the caller kept from the last result for one target. */
export type PreviousRecord = {
  type: HarmType;
  answers: Record<string, Answer>;
  missing: string[];
  answerVersion: number;
  target?: string;
  evidence?: Evidence;
};

export type ShareInput = {
  targets: QuestionTarget[];
  /** Keyed by `target`. */
  previous?: Record<string, PreviousRecord>;
};

export type SharedTarget = {
  target: string;
  type: HarmType;
  answers: Record<string, Answer>;
  missing: string[];
  answerVersion: number;
  evidence?: Evidence;
};

/** One thing to ask, and the targets its answer is used for. */
export type Question = { field: string; targets: string[] };

export type ShareResult =
  | { targets: SharedTarget[]; questions: Question[]; blocked?: string[] }
  | { state: "CONFLICT"; field: string }
  | { state: "HOLD" };

/** Targets with equal keys may share the answers of their `common` fields. */
function groupKey({ caseId, person, purpose, facts, evidenceVersion, type }: QuestionTarget): string {
  return JSON.stringify([caseId, person, purpose, facts, evidenceVersion ?? null, type]);
}

/** The answer a target brought for a field. A blank string is no answer. */
function ownAnswer({ answers }: QuestionTarget, field: string): Answer | undefined {
  const value = Object.hasOwn(answers, field) ? answers[field] : undefined;
  return typeof value === "string" && !isText(value.trim()) ? undefined : value;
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
function approvalKey({ type, answers, missing, evidence }: PreviousRecord | SharedTarget): string {
  const sortedAnswers = Object.entries(answers).sort(([a], [b]) => (a < b ? -1 : 1));
  return JSON.stringify([type, sortedAnswers, [...missing].sort(), evidence ?? null]);
}

/** The record kept for this target, never a member every object has, such as `constructor`. */
function recordOf(previous: ShareInput["previous"], target: string): PreviousRecord | undefined {
  return previous && Object.hasOwn(previous, target) ? previous[target] : undefined;
}

/** 1 without a previous record, one more than before when something changed. It never goes down. */
function nextVersion(result: SharedTarget, before?: PreviousRecord): number {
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
  const result: SharedTarget = { target, type, answers: Object.fromEntries(answers), missing, answerVersion: 1 };
  if (evidenceVersion !== undefined && version !== undefined) result.evidence = [facts, evidenceVersion, version];
  result.answerVersion = nextVersion(result, before);
  return result;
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
 * it neither calls a tool nor stores or sends anything.
 */
export function shareAnswers(input: unknown): ShareResult {
  // The shape is not checked yet: malformed input is not turned into HOLD here.
  const { targets, previous } = input as ShareInput;
  // Nothing is shared without an identified damage fact, or across cases or persons.
  const [first] = targets;
  if (targets.some((item) => !isText(item.facts) || item.caseId !== first!.caseId || item.person !== first!.person)) {
    return { state: "HOLD" };
  }
  // One post takes one reason at a time.
  if (new Set(targets.map((item) => item.target)).size < targets.length) return { state: "CONFLICT", field: "target" };
  const { groups, conflicts } = collectShared(targets);
  const open = targets.filter((item) => !conflicts.has(groupKey(item)));
  const [field] = conflicts.values();
  if (field !== undefined && open.length === 0) return { state: "CONFLICT", field };
  const blocked = targets.filter((item) => conflicts.has(groupKey(item))).map((item) => item.target);
  const rows = open.map((item): [QuestionTarget, SharedTarget] => [
    item,
    shareTarget(item, groups.get(groupKey(item))!, recordOf(previous, item.target)),
  ]);
  return {
    targets: rows.map(([, result]) => result),
    questions: askQuestions(rows),
    ...(blocked.length > 0 && { blocked }),
  };
}
