export type ConfirmInput = {
  /** What the device read. Only for showing a candidate; never part of the result. */
  ocr: string;
  confirmed: boolean;
  /** The account name the user confirmed or corrected. */
  edited: string;
};

export type Confirmed = { clue: "ACCOUNT"; alias: string; released: true };

export type Review = { state: "REVIEW"; released: false };

const ACCOUNT_NAME = /^[A-Za-z0-9_.]{1,30}$/;

export function confirmAccount({ confirmed, edited }: ConfirmInput): Confirmed | Review {
  if (confirmed !== true) return { state: "REVIEW", released: false };

  const alias = edited.replace(/^@/, "");
  if (!ACCOUNT_NAME.test(alias)) return { state: "REVIEW", released: false };

  return { clue: "ACCOUNT", alias, released: true };
}
