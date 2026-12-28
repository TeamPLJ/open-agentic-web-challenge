import { isExactText, type HarmType } from "../eligibility/check-eligibility.ts";
import type { Desk } from "../executor/bound-read.ts";
import type { ConfirmedFacts } from "../investigation/investigation.ts";
import type { Answer } from "../questions/share-answers.ts";
import { serviceAt } from "../../platform/common.ts";
import { selectForm, type Plan } from "../../platform/forms/index.ts";
import type { DraftTarget } from "../selection/select-draft-target.ts";

export type Source = NonNullable<ReturnType<Desk["formSource"]>>;
export type Field = "private" | "ageAtCreation" | "consent" | "change" | "description" | "medium" | "timeRange";
export type Edits = Partial<Record<Field, Answer | null>> & { exception?: boolean };
export type Stage = {
  questions: Field[];
  reasons: HarmType[];
  facts: ConfirmedFacts;
  answers: Record<string, Answer>;
  guide?: "AGE_RESTRICTION" | "PUBLICATION_ALLOWED" | "NO_SUPPORTED_FORM";
  hold?: "INSUFFICIENT_EVIDENCE" | "CONFLICT" | "EXCEPTION" | "RECHECK_POST";
  type?: HarmType;
  invalidAge?: boolean;
};

export function scope(source: Source, type: HarmType, field: Field) {
  const { eligible, person, material, facts, revision, target, row } = source;
  // Unconfirmed matches have no shared material ID. Two absent IDs cannot
  // establish that the user described the same image in both posts.
  const local = !material || field === "timeRange" || field === "medium" || field === "change";
  const meaning = field === "ageAtCreation" || field === "description" || field === "consent"
    ? [source.post.service, field] : field;
  return JSON.stringify([eligible.caseId, person, "REPORT", facts, revision, material, type, meaning,
    local ? [target, row.version] : null]);
}

// Edits belong to the tab, never to the provider. A cleared value overrides the initial statement.
export function assess(desk: Desk, source: Source, edits: Edits, preferred?: HarmType): Stage {
  const { eligible, row, post, applicable, excluded } = source;
  const facts: ConfirmedFacts = {};
  const answers: Record<string, Answer> = {};
  const stage: Stage = { questions: [], reasons: [], facts, answers };
  const hold = (hold: Stage["hold"]) => ({ ...stage, hold });
  const ask = (field: Field) => ({ ...stage, questions: [field] });
  if (excluded || edits.exception) return hold("EXCEPTION");
  if (applicable) {
    const intimate = "private" in edits ? edits.private : source.intimate ?? eligible.intimate;
    if (!("private" in edits) && typeof source.intimate === "boolean" && eligible.intimate !== null &&
        source.intimate !== eligible.intimate) return hold("CONFLICT");
    if (typeof intimate === "boolean") facts.private = intimate;
    else if ("private" in edits) facts.private = undefined;
    const age = "ageAtCreation" in edits ? edits.ageAtCreation : source.age;
    const consent = "consent" in edits ? edits.consent :
      typeof source.denied === "boolean" ? !source.denied : undefined;
    const change = "change" in edits ? edits.change : source.change;
    if ("change" in edits) facts.change = isExactText(change) ? change : undefined;
    if (isExactText(change)) answers.change = change;
    if (age === "ADULT" || age === "MINOR") answers.ageAtCreation = age;
    else if (age != null && age !== "") stage.invalidAge = true;
    if (typeof consent === "boolean" && (post.service !== "PROFILE" || age === "ADULT")) answers.consent = consent;
    if ("consent" in edits) facts.denied = typeof consent === "boolean" ? !consent : undefined;
  }

  if (source.canDescribe && isExactText(edits.change)) {
    facts.forPost = { ref: row.candidate, version: row.version };
    facts.change = answers.change = edits.change;
  }
  const decision = desk.evidence(row.candidate, facts);
  if ("qualified" in decision) stage.reasons = decision.reasons;
  const canReport = (reason: HarmType) => reason !== "IMPERSONATION" || post.service !== "VIDEO";
  // A user choice must still qualify. Otherwise collect the missing NCII facts
  // before suggesting a category, even if another reason is already supported.
  const choice = preferred && stage.reasons.includes(preferred) && canReport(preferred) ? preferred : undefined;
  const selected = choice ?? stage.reasons.find(canReport);
  const needsNcii = applicable && eligible.types.includes("NCII") && facts.private !== false &&
    answers.consent !== true && (facts.private === undefined || answers.consent === undefined);
  const needsChange = applicable && eligible.types.includes("SYNTHETIC") && !stage.reasons.includes("SYNTHETIC");
  const intent = choice ?? (needsNcii ? "NCII" : selected ??
    (needsChange ? "SYNTHETIC" : stage.reasons[0] ?? eligible.type));
  stage.type = intent;
  if (intent !== "IMPERSONATION" && applicable) {
    const f1 = post.service === "PROFILE";
    if (f1 && facts.private !== false) {
      if (!answers.ageAtCreation) return ask("ageAtCreation");
      if (answers.ageAtCreation === "MINOR") return { ...stage, guide: "AGE_RESTRICTION" };
    }
    if (f1 || intent === "NCII") {
      if (facts.private === undefined) return ask("private");
      if (!facts.private) {
        if (f1 && stage.reasons.includes(intent)) return { ...stage, guide: "NO_SUPPORTED_FORM" };
        return hold("INSUFFICIENT_EVIDENCE");
      }
    }
    if (f1 || intent === "NCII") {
      if (answers.consent === undefined) return ask("consent");
      if (answers.consent) return f1 ? { ...stage, guide: "PUBLICATION_ALLOWED" } : hold("EXCEPTION");
    }
    if (intent === "SYNTHETIC" && !stage.reasons.includes(intent)) {
      return ask("change");
    }
  }
  if (!canReport(intent) && stage.reasons.includes(intent)) return { ...stage, guide: "NO_SUPPORTED_FORM" };
  if (!selected) return hold("INSUFFICIENT_EVIDENCE");
  if (!serviceAt(post.site, post.service)) return hold("RECHECK_POST");
  for (const name of ["description", "medium", "timeRange"] as const) {
    const value = edits[name];
    if (isExactText(value)) answers[name] = value;
  }
  return stage;
}

export function planFor(source: Source, stage: Stage, target: DraftTarget) {
  const intimate = stage.facts.private ?? source.eligible.intimate;
  return selectForm({ ...source.eligible, intimate }, target);
}

export function answerFields(plan: Plan, stage: Stage, source: Source) {
  const { post } = source;
  const known: Record<string, Answer | undefined> = {
    ...stage.answers, capacity: "SELF", kind: stage.type,
    subject: "SELF", relationship: "SELF", position: post.service,
    profile: post.postId, displayName: post.displayName, userName: post.alias,
  };
  const answers: Record<string, Answer> = {};
  for (const field of [...plan.common, ...plan.local]) {
    const value = known[field];
    if (value !== undefined) answers[field] = value;
  }
  return answers;
}
