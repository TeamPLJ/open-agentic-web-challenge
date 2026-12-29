import { type CaseFile, type RestoreResult, restoreCaseFile } from "./case-file.ts";

/** What the screen shows where it offers to save. */
export const CASE_FILE_COPY = {
  saveButton: "Save case file",
  saveNotice: "This file contains request numbers for attempted demo reports. It does not confirm delivery. Save it only on a device you trust.",
} as const;

/** The browser objects a download needs. `window` provides both. */
export type DownloadBrowser = {
  document: { createElement(tag: "a"): { href: string; download: string; click(): void } };
  URL: { createObjectURL(blob: Blob): string; revokeObjectURL(url: string): void };
};

/** Downloads the `file` of `saveCaseFile`. Call it only when the user asks to save. */
export function downloadCaseFile(file: CaseFile, { document, URL }: DownloadBrowser): void {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([JSON.stringify(file)], { type: "application/json" }));
  try {
    link.download = "case-file.json";
    link.click();
  } finally {
    URL.revokeObjectURL(link.href);
  }
}

/**
 * Reads the one file the user picked and restores it. The caller opens a file
 * only when the D01 route is `RESTORE`.
 */
export async function readCaseFile(picked: { text(): Promise<string> }): Promise<RestoreResult> {
  let file: unknown;
  try {
    file = JSON.parse(await picked.text());
  } catch {
    return { state: "INVALID" };
  }
  return restoreCaseFile({ file });
}
