export type ConfirmInput = {
  /** What the device read. Only for showing a candidate; never part of the result. */
  ocr: string;
  confirmed: boolean;
  /** The account name the user confirmed or corrected. */
  edited: string;
};

export type Confirmed = { clue: "ACCOUNT"; alias: string; released: true };

export type Review = { state: "REVIEW"; released: false };

export type Retry = { state: "RETRY"; released: false };

const ACCOUNT_NAME = /^[A-Za-z0-9_.]{1,30}$/;

/** The account name rule, shared by the candidate shown and the value the user confirms. */
function toAlias(value: string): string | undefined {
  const alias = value.replace(/^@/, "");
  return ACCOUNT_NAME.test(alias) ? alias : undefined;
}

/**
 * The one value to show the user. A whole line has to be an account name,
 * so words are never cut out of a sentence in the capture.
 */
export function pickCandidate(ocr: string): { candidate: string } | Retry {
  for (const line of ocr.split("\n")) {
    const candidate = toAlias(line.trim());
    if (candidate !== undefined) return { candidate };
  }
  return { state: "RETRY", released: false };
}

export function confirmAccount({ ocr, confirmed, edited }: ConfirmInput): Confirmed | Review | Retry {
  if (ocr.trim() === "") return { state: "RETRY", released: false };
  if (confirmed !== true) return { state: "REVIEW", released: false };

  const alias = toAlias(edited);
  if (alias === undefined) return { state: "REVIEW", released: false };

  return { clue: "ACCOUNT", alias, released: true };
}
