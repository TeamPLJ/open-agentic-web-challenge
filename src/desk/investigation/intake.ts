import { checkAddress, type AddressClue } from "../address/check-address.ts";
import { confirmAccount, type ConfirmInput } from "../capture/confirm-account.ts";
import {
  checkEligibility, isExactText, isPlainRecord, type BoundStatement, type Eligible, type Guidance,
} from "../eligibility/check-eligibility.ts";

export type Site = AddressClue["site"];
export type Clue = AddressClue | { site: Site; clue: "ACCOUNT"; alias: string };
export type Intake = { eligible: Eligible; person: string; statement?: BoundStatement; clues: Clue[] };
export const invalid = { state: "INVALID", calls: 0 } as const;

/** D02 has two different return contracts. Retain the first one even when a statement is present. */
export function bindIntake(input: unknown): Intake | Guidance | typeof invalid {
  if (!isPlainRecord(input) || input.resume === true || input.restored === true || input.route === "RESTORE") return invalid;
  try {
    const { statement, addresses = [], captures = [], ...facts } = input;
    const eligible = checkEligibility(facts);
    if ("state" in eligible) return eligible;
    if (!("types" in eligible) || !isExactText(eligible.caseId) || !isExactText(facts.person) ||
        !Array.isArray(addresses) || !Array.isArray(captures) || !Array.from(eligible.types).every(Boolean)) {
      return invalid;
    }
    const result: Intake = { eligible, person: facts.person, clues: [] };
    if (statement !== undefined) {
      const bound = checkEligibility({ ...eligible, person: facts.person, statement });
      if (!("claim" in bound) || bound.caseId !== eligible.caseId || bound.person !== facts.person) return invalid;
      result.statement = bound;
    }
    // Never turn a free-text clue into an account or expose an unconfirmed OCR result.
    for (const raw of [eligible.clue, ...addresses]) {
      if (typeof raw !== "string") continue;
      const address = checkAddress(raw);
      if ("clue" in address) result.clues.push(address);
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
