import { checkAddress, type AddressClue } from "../address/check-address.ts";
import { confirmAccount, parseAccountName, type ConfirmInput } from "../capture/confirm-account.ts";
import {
  checkInvestigation, isExactText, isPlainRecord, type BoundStatement, type Eligible, type FaceDiscovery, type Guidance,
} from "../eligibility/check-eligibility.ts";

export type Site = AddressClue["site"];
export type Clue = AddressClue | { site: Site; clue: "ACCOUNT"; alias: string };
export type Intake = { eligible: Eligible | FaceDiscovery; person: string; statement?: BoundStatement; clues: Clue[] };
export const invalid = { state: "INVALID", calls: 0 } as const;

/** D02 has two different return contracts. Retain the first one even when a statement is present. */
export function bindIntake(input: unknown): Intake | Guidance | typeof invalid {
  if (!isPlainRecord(input) || input.resume === true || input.restored === true || input.route === "RESTORE") return invalid;
  try {
    const { statement, addresses = [], captures = [], directAccounts = [], ...facts } = input;
    const eligible = checkInvestigation(facts);
    if ("state" in eligible) return eligible;
    if (!("types" in eligible) || !isExactText(eligible.caseId) || !isExactText(facts.person) ||
        !Array.isArray(addresses) || !Array.isArray(captures) || !Array.isArray(directAccounts) ||
        !Array.from(eligible.types).every(Boolean)) {
      return invalid;
    }
    if (eligible.type === null && (addresses.some(a => a !== "") || captures.length || directAccounts.length)) return invalid;
    const result: Intake = { eligible, person: facts.person, clues: [] };
    if (statement !== undefined) {
      const bound = checkInvestigation({ ...eligible, person: facts.person, statement });
      if (!("claim" in bound) || bound.caseId !== eligible.caseId || bound.person !== facts.person) return invalid;
      result.statement = bound;
    }
    // Never turn a free-text clue into an account or expose an unconfirmed OCR result.
    for (const raw of [eligible.clue, ...addresses]) {
      if (typeof raw !== "string") continue;
      const address = checkAddress(raw);
      if ("clue" in address) result.clues.push(address);
    }
    // A typed target is neither a screenshot nor a statement about account ownership.
    for (const entry of directAccounts) {
      if (!isPlainRecord(entry) || entry.confirmed !== true || typeof entry.alias !== "string" ||
          (entry.site !== "SOCIAL" && entry.site !== "VIDEO")) continue;
      const alias = parseAccountName(entry.alias);
      if (alias) result.clues.push({ site: entry.site, clue: "ACCOUNT", alias });
    }
    for (const capture of captures) {
      if (!isPlainRecord(capture) || (capture.site !== "SOCIAL" && capture.site !== "VIDEO") ||
          typeof capture.ocr !== "string" || typeof capture.edited !== "string") continue;
      const account = confirmAccount(capture as ConfirmInput);
      if (account.released) result.clues.push({ site: capture.site, clue: "ACCOUNT", alias: account.alias });
    }
    result.clues = [...new Map(result.clues.map((clue) => [JSON.stringify(clue), clue])).values()];
    return result;
  } catch {
    return invalid;
  }
}
