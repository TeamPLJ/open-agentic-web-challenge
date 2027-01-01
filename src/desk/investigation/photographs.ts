import { isPlainRecord } from "../eligibility/check-eligibility.ts";
import type { Row } from "../candidates/dedup-candidate.ts";
import type { Quality } from "../../platform/compare/contracts.ts";
import { verdict, type Comparison, type Receipt } from "./device.ts";

export type ImageResult = Comparison & {
  faces?: { recheck: boolean }[];
  crossChecked?: boolean; human_review?: boolean;
  retry?: "SMALL_FACE" | "LOW_QUALITY";
};
type Compare = (bytes: Uint8Array, receipt: Receipt, signal: AbortSignal, quality?: Quality) => Promise<ImageResult>;
export type PhotoModule = {
  compareCopy?: Compare;
  compareFaces?: Compare;
  /** An independent comparison against the actual permitted source, never a similarity threshold. */
  identical?: (bytes: Uint8Array, receipt: Receipt, signal: AbortSignal) => Promise<boolean>;
};

export type Finding = { missing?: "SSCD"; review?: "HUMAN" | "QUALITY" } & (
  | { code: "MATCH"; signal: "PHOTO_SIMILAR" | "FACE_SIMILAR"; basis: "pdq" | "sscd" | "face"; recheck: boolean }
  | { code: "NO_MATCH" | "NO_FACE" | "HOLD" | "ERROR"; recheck: boolean });
export type Verified = { finding: Finding; same: boolean };
export type Ticket = { ticket: string; expiresAt: number };
export type Work = {
  quality: Quality; pendingReview?: boolean; permission?: Ticket; completed?: Verified; expired?: boolean;
  photoUntil?: number;
};
export type PhotoInput = {
  row: Row; receipt: Receipt; signal: AbortSignal; engine: PhotoModule; current: () => boolean; work: Work;
};
export type ReceivePhoto = (input: PhotoInput) => Promise<Verified | "PAUSED">;

export function discardWork(work: Work) {
  work.photoUntil = undefined;
  work.quality = "SMALL";
  work.expired = undefined;
  work.permission = undefined;
  work.completed = undefined;
  work.pendingReview = undefined;
}
export function nextPhoto(work: Work) {
  if (work.photoUntil !== undefined && work.photoUntil <= Date.now()) discardWork(work);
  if (work.completed) return "verify post";
  return work.permission && work.permission.expiresAt > Date.now() ? "photo" : "photo permission";
}

/** Only the decision crosses the K04 boundary. Raw scores, images and per-face
 * records do not become investigation evidence or model context. */
export function finding(receipt: Receipt, response: ImageResult): Finding {
  const unknown = { code: "HOLD", recheck: false } as const;
  if (!isPlainRecord(response)) return unknown;
  const faces = response.faces ?? [];
  if (!Array.isArray(faces) || !Array.from(faces).every(f => typeof f?.recheck === "boolean")) return unknown;
  const recheck = faces.some(f => f.recheck);
  if (response.verdict === "ERROR") return { code: "ERROR", recheck };
  if (response.human_review === true && receipt.scope.kind === "FACE_PAST") return { ...unknown, recheck, review:"HUMAN" };
  const decision = verdict(receipt, response);
  const missing = receipt.scope.kind === "COPY" && receipt.requiresSSCD === true && Array.isArray(response.performed) &&
    response.performed.includes("pdq") && !response.performed.includes("sscd") ? { missing: "SSCD" as const } : {};
  if (decision === "NO_FACE" || decision === "NO_MATCH") return { code: decision, recheck };
  if (decision !== "MATCH") return { ...unknown, recheck, ...missing };
  const { basis } = response;
  if (basis === "pdq" || basis === "sscd") return { code: "MATCH", signal: "PHOTO_SIMILAR", basis, recheck, ...missing };
  if (basis === "face" && response.crossChecked === true) {
    return { code: "MATCH", signal: "FACE_SIMILAR", basis, recheck };
  }
  return { ...unknown, recheck };
}
