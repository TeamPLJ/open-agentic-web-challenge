import type { CaseIdStorage } from "./contract.ts";

/** The only localStorage key D01 writes. Renaming it orphans ids already saved. */
const STORAGE_KEY = "d01.caseId";

/** Ticket 02. A new `C` + 32 lowercase hex id from the device's secure random source. */
export function newCaseId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return "C" + Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Ticket 02. The saved id, or a freshly issued one once it is saved; undefined on failure. */
export function obtainCaseId(storage: CaseIdStorage, issue: () => string): string | undefined {
  try {
    const saved = storage.getItem(STORAGE_KEY);
    if (saved !== null) return saved;
    const caseId = issue();
    storage.setItem(STORAGE_KEY, caseId);
    return caseId;
  } catch {
    return undefined;
  }
}
