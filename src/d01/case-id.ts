import type { CaseIdStorage } from "./contract.ts";

/** Ticket 02. A new `C` + 32 lowercase hex id from the device's secure random source. */
export function newCaseId(): string {
  throw new Error("not implemented: ticket 02");
}

/** Ticket 02. The saved id, or a freshly issued one once it is saved; undefined on failure. */
export function obtainCaseId(storage: CaseIdStorage, issue: () => string): string | undefined {
  throw new Error("not implemented: ticket 02");
}
