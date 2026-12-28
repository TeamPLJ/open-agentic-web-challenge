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

export function retry(): Retry {
  return { state: "RETRY", released: false };
}

/** The account name rule, shared by the candidate shown and the value the user confirms. */
export function parseAccountName(value: string): string | undefined {
  const name = value.replace(/^@/, "");
  return ACCOUNT_NAME.test(name) ? name : undefined;
}

/**
 * The one value to show the user. A whole line has to be an account name,
 * so words are never cut out of a sentence in the capture.
 */
export function pickCandidate(ocr: string): { candidate: string } | Retry {
  for (const line of ocr.split("\n")) {
    const candidate = parseAccountName(line.trim());
    if (candidate !== undefined) return { candidate };
  }
  return retry();
}

export function confirmAccount({ ocr, confirmed, edited }: ConfirmInput): Confirmed | Review | Retry {
  // Only a blank read retries here. What a read says never changes the result,
  // so a read with no candidate still releases a name the user confirmed.
  if (ocr.trim() === "") return retry();
  if (confirmed !== true) return { state: "REVIEW", released: false };

  const alias = parseAccountName(edited);
  if (alias === undefined) return { state: "REVIEW", released: false };

  return { clue: "ACCOUNT", alias, released: true };
}
