import { confirmAccount, pickCandidate, retry, type Confirmed, type Retry, type Review } from "./confirm-account.ts";

export type OpenCapture = {
  /** The one value to show the user. Gone once the capture is confirmed or cancelled. */
  readonly candidate: string | undefined;
  /** Takes the name the user confirmed or corrected. A REVIEW keeps the capture open for another try. */
  confirm(edited: string): Confirmed | Review | Retry;
  cancel(): void;
};

/**
 * Reads one capture on the device. The image is not kept after the read, and what
 * was read is held in memory only until the user confirms or cancels.
 */
export async function readCapture<Source>(
  image: Source,
  read: (image: Source) => Promise<string>,
): Promise<OpenCapture | Retry> {
  let ocr: string;
  try {
    ocr = await read(image);
  } catch {
    return retry();
  }
  const picked = pickCandidate(ocr);
  if (!("candidate" in picked)) return picked;

  let held: { ocr: string; candidate: string } | undefined = { ocr, candidate: picked.candidate };
  return {
    get candidate() {
      return held?.candidate;
    },
    confirm(edited) {
      // Released already: the capture has to be uploaded again.
      if (!held) return retry();
      const result = confirmAccount({ ocr: held.ocr, confirmed: true, edited });
      if ("alias" in result) held = undefined;
      return result;
    },
    cancel() {
      held = undefined;
    },
  };
}
