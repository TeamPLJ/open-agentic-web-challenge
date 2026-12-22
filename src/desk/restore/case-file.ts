export type Site = "SOCIAL" | "VIDEO";

/** One attempted report: the site it went to and its request number there. */
export type CaseRequest = { site: Site; requestId: string };

/** Everything a saved case file holds. */
export type CaseFile = { version: 1; caseId: string; requests: CaseRequest[] };

/** An entry of an attempted report. Its other fields (`code`, `revision`, ...) are dropped. */
export type AttemptedEntry = CaseRequest & { [field: string]: unknown };

export type SaveInput = { caseId: string; entries: AttemptedEntry[] };

export type SaveResult = { file: CaseFile } | { state: "INVALID" };

export type RestoreInput = { file: CaseFile };

/** A reopened case: request numbers only, with no grant and no calls left. */
export type RestoredCase = {
  caseId: string;
  requests: CaseRequest[];
  active: false;
  remaining: 0;
  restored: true;
};

export type RestoreResult = RestoredCase | { state: "INVALID" };

const copyRequest = ({ site, requestId }: CaseRequest): CaseRequest => ({ site, requestId });

/**
 * Turns the attempted reports of a case into its case file. Every entry counts as
 * attempted, whatever its `code`. Pure: it neither downloads nor stores anything.
 *
 * The caller's part:
 * - Save only when the user asks, and offer it only when there is an entry.
 * - When a response is lost, put that report in `entries` before offering to save.
 * - Make sure `entries` belong to this `caseId`. They are not compared with it.
 */
export function saveCaseFile(input: unknown): SaveResult {
  const { caseId, entries } = input as SaveInput;
  return { file: { version: 1, caseId, requests: entries.map(copyRequest) } };
}

/**
 * Reopens a case file for status lookup only. `active`, `remaining` and `restored`
 * are constants, never read from the input. Pure: it neither calls a tool nor
 * stores or sends anything.
 *
 * The caller's part:
 * - Open a file only when the D01 route is `RESTORE`.
 * - A restore is not proof of ownership. Do not use a pair as `attempts` until the
 *   server has confirmed that it belongs to the account signed in now.
 * - In the restored tab, approve and write nothing, and read only the status.
 * - For D05, pass the one chosen pair as one `sites` and one `requestIds` value.
 */
export function restoreCaseFile(input: unknown): RestoreResult {
  const { file } = input as RestoreInput;
  return {
    caseId: file.caseId,
    requests: file.requests.map(copyRequest),
    active: false,
    remaining: 0,
    restored: true,
  };
}
