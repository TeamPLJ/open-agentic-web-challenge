// Operation names are a contract between the published network and its
// callers. Check the inventory at build time, before a visitor pays for a turn.
const required = {
  Intake: ["connected", "preview", "followUp", "caseEvidence", "review", "guide"],
  Planner: ["visitor", "continuing", "initial", "identity", "answer", "results", "change", "stage", "summary",
    "chooseDetail", "chooseClue", "partnerRead", "assessReads", "postQuestion"],
  Normalizer: ["bio", "pickQuestion", "reviewCandidates", "reviewMaterials"],
} as const;

export type IntakeOperation = typeof required.Intake[number];
export type OperationReader = <R extends keyof typeof required>(
  role: R, operation: (typeof required)[R][number]
) => string;

export function checkDeskOperations(operations: unknown) {
  for (const [role, keys] of Object.entries(required)) {
    const group = operations && typeof operations === "object" ?
      (operations as Record<string,unknown>)[role] : undefined;
    if (role === "Intake" && group && typeof group === "object" && Object.keys(group).length !== keys.length)
      throw Error("Unexpected Intake instructions");
    for (const key of keys) {
      const text = group && typeof group === "object" ? (group as Record<string,unknown>)[key] : undefined;
      if (typeof text !== "string" || !text.trim()) throw Error("Missing Desk instructions for " + role + "." + key);
    }
  }
}
