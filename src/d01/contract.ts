export type StartResult =
  | { route: "INTAKE"; caseId: string }
  | { route: "RESTORE" }
  | { route: "WAIT" };

/** Returns the confirmed case id, or undefined when it could not be saved. */
export type ObtainCaseId = () => string | undefined;

export type CaseIdStorage = Pick<Storage, "getItem" | "setItem">;
