import { PROCEDURES } from "./intake-definition.ts";

export type Procedure = "self" | "scope" | "clarify" | "identity" | "operator" | "unauthorized" | "captureOther" | "change" | "description" | "private" | "ageAtCreation" | "consent" | "medium" | "timeRange" | "answers" | "waiting" | "limit" | "subject" | "region" | "intimate" | "issue" | "sites" | "method" | "connect" | "prepare" | "photos" | "intakePlan" | "plan" | "paused" | "resume" | "accounts" | "capture" | "progress" | "matches" | "approval" | "delivery";
export const fixedQuestions = {
  subject: "Are you 18 or older and reporting for yourself?",
  region: "Do you currently live in the United States?",
  intimate: "Does this involve private intimate material?",
};

export function procedureRule(step: Procedure) {
  return Object.hasOwn(PROCEDURES, step) ? PROCEDURES[step] : undefined;
}

export function procedureFor(id: string): Procedure {
  if (id.startsWith("connect-")) return "connect";
  if (id.startsWith("prepare-")) return "prepare";
  if (/^(face-photos|copy-photo)/.test(id)) return "photos";
  if (id.startsWith("change-")) return "change";
  if (id.startsWith("answer-")) {
    for (const field of ["operator","private","ageAtCreation","consent","medium","timeRange","description","change"] as const)
      if (id === "answer-" + field || id.startsWith("answer-" + field + "-")) return field;
    return "answers";
  }
  if (Object.hasOwn(PROCEDURES, id)) return id as Procedure;
  return "progress";
}

// Planner ranks question identifiers, never private answers. The device
// intersects this plan with current missing fields and their prerequisites.
export const intakeQuestions = ["issue","subject","region","intimate","identity","sites","method"] as const;
export type IntakeQuestion = typeof intakeQuestions[number];
export function questionPlan(value:unknown): value is IntakeQuestion[] {
  return Array.isArray(value) && value.every(id=>intakeQuestions.includes(id)) && new Set(value).size===value.length;
}
export function nextQuestion(plan:readonly IntakeQuestion[],pending:Record<IntakeQuestion,boolean>) {
  const ranked=plan.find(id=>pending[id]);
  if (ranked) return ranked;
  const remaining=intakeQuestions.filter(id=>pending[id]);
  return remaining.length===1 ? remaining[0] : undefined;
}
