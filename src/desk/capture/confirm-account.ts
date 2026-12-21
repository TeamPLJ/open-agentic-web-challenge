export type ConfirmInput = {
  /** What the device read. Only for showing a candidate; never part of the result. */
  ocr: string;
  confirmed: boolean;
  /** The account name the user confirmed or corrected. */
  edited: string;
};

export type Confirmed = { clue: "ACCOUNT"; alias: string; released: true };

export type Review = { state: "REVIEW"; released: false };

export function confirmAccount({ confirmed, edited }: ConfirmInput): Confirmed | Review {
  if (confirmed !== true) return { state: "REVIEW", released: false };

  return { clue: "ACCOUNT", alias: edited.replace(/^@/, ""), released: true };
}
