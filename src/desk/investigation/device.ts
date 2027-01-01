import { isExactText, isPlainRecord } from "../eligibility/check-eligibility.ts";
import type { Row } from "../candidates/dedup-candidate.ts";
import type { PhotoModule } from "./photographs.ts";

export type Kind = "COPY" | "FACE_PAST";
// Network bytes for this preparation only. "done" on model steps counts
// verified parts, including any that were reused from local storage.
export type ModelTransfer = { received: number; pending: boolean };
export type Progress = (step: "MODELS" | "DOWNLOAD" | "REGISTER" | "TILES" | "COMPARE" | "RECHECK" | "READY" |
  "MODEL_FAILED" | "REGISTRATION_FAILED" | "PHOTO_REJECTED" | "REGISTRATION_EXPIRED" | "COPY_LIMITED",
  done?: number, total?: number, transfer?: ModelTransfer) => void;
export type Choice = { material?: string; source: "COPY" | "SELF"; consented: boolean; direct?: boolean };
export type Reference = {
  ref: string; purpose: "HASH" | "FACE_PAST"; released: true;
  source: Choice["source"]; allowed: boolean; consented: boolean;
  module: "HASH" | "FACE"; modelVersion: string; installed: string; ready: boolean;
  faces?: number; case_id?: string; from_records?: number; expires_in?: number;
  toolResults?: {
    models: { ready: boolean }; created: { case_id: string; ttl_sec: number };
    intake: { accepted: boolean; original_destroyed: boolean; record_id: string }[];
    template: { from_records: number }; status: { expires_in: number };
  };
};
export type LocalScope = { caseId: string; grant: string; material: string; kind: Kind };
export type Model = { module: "HASH" | "FACE"; modelVersion: string; ready: boolean };
export type Receipt = {
  scope: LocalScope; reference: Reference; evaluation: Model; expiresAt: number;
  /** A new revision for each replacement, even if the short alias is reused. */
  revision: number; requiresSSCD?: boolean;
};
export type Comparison = {
  verdict: "MATCH" | "NO_MATCH" | "NO_FACE" | "HOLD" | "ERROR";
  performed: ("pdq" | "sscd" | "face")[];
  basis?: "pdq" | "sscd" | "face";
};

/** Synchronous metadata only. The desk never receives a template, hash, image or score. */
export interface DeviceModule {
  prepareCopy?: (scope: LocalScope, bytes: Uint8Array, progress?: Progress) => Promise<boolean>;
  prepareFaces?: (scope: LocalScope, photos: Uint8Array[], progress?: Progress) => Promise<boolean>;
  photos?: PhotoModule;
  current(scope: LocalScope): Receipt | undefined;
  compare(row: Row, receipt: Receipt, signal: AbortSignal): Promise<Comparison>;
  destroy(scope: LocalScope): void;
}

/** Tab-local dependencies, supplied by the bootstrap only. No browser globals or model input. */
export class Device {
  #modules: Partial<Record<Kind, DeviceModule>>;
  #listeners = new Set<(kind: Kind) => void>();

  constructor(modules: Partial<Record<Kind, DeviceModule>> = {}) {
    this.#modules = { ...modules };
  }
  installed(kind: Kind): DeviceModule | undefined {
    return this.#modules[kind];
  }
  replace(kind: Kind, module?: DeviceModule) {
    if (this.installed(kind) === module) return;
    this.#modules[kind] = module;
    for (const notify of this.#listeners) notify(kind);
  }
  onChange(notify: (kind: Kind) => void) {
    this.#listeners.add(notify);
    return () => this.#listeners.delete(notify);
  }
}

function positive(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) > 0;
}

/** K02 accepts the compact status or the complete intake transcript, never a mixture. */
function validFace(ref: Reference): boolean {
  if (ref.source !== "SELF" || ref.faces !== 1 || ref.purpose !== "FACE_PAST") return false;
  const tools = ref.toolResults;
  if (tools === undefined) {
    return typeof ref.case_id === "string" && /^[a-f0-9]{16}$/.test(ref.case_id) &&
      positive(ref.expires_in) && positive(ref.from_records) && ref.from_records >= 2;
  }
  if (ref.case_id !== undefined || ref.from_records !== undefined || ref.expires_in !== undefined) return false;
  if (tools?.models?.ready !== true || typeof tools.created?.case_id !== "string" ||
      !/^[a-f0-9]{16}$/.test(tools.created.case_id) || !positive(tools.created.ttl_sec) ||
      !positive(tools.status?.expires_in) || tools.status.expires_in > tools.created.ttl_sec ||
      !Array.isArray(tools.intake) || tools.intake.length < 2 ||
      tools.template?.from_records !== tools.intake.length) return false;
  const ids = new Set<string>();
  for (const record of tools.intake) {
    if (record?.accepted !== true || record.original_destroyed !== true || !isExactText(record.record_id)) return false;
    ids.add(record.record_id);
  }
  return ids.size === tools.intake.length;
}

/** Verify the returned K01/K02 metadata against K05-6, not just a short ref or a ready flag.
 * HASH here is a processing module, never a submission grant. */
export function usable(scope: LocalScope, receipt: Receipt, now: number): boolean {
  const { reference: ref, evaluation, scope: owner } = receipt;
  const module = scope.kind === "COPY" ? "HASH" : "FACE";
  if (owner?.caseId !== scope.caseId || owner.kind !== scope.kind || owner.grant !== scope.grant ||
      owner.material !== scope.material || !positive(receipt.revision) ||
      !positive(receipt.expiresAt) || receipt.expiresAt <= now ||
      evaluation?.module !== module || evaluation.ready !== true || !isExactText(evaluation.modelVersion) ||
      ref?.module !== module || ref.ready !== true || ref.modelVersion !== evaluation.modelVersion ||
      ref.installed !== evaluation.modelVersion || ref.allowed !== true || ref.consented !== true ||
      !isExactText(ref.ref) || ref.released !== true) return false;
  return scope.kind === "COPY" ? ref.source === "COPY" && ref.purpose === "HASH" : validFace(ref);
}

/** A partial negative is not a negative for the complete check. */
export function verdict(receipt: Receipt, result: Comparison): "MATCH" | "NO_MATCH" | "NO_FACE" | undefined {
  if (!isPlainRecord(result) || !Array.isArray(result.performed)) return;
  const { verdict, performed, basis } = result;
  if (receipt.scope.kind === "COPY") {
    if (!performed.includes("pdq") || !Array.from(performed).every(x => x === "pdq" || x === "sscd")) return;
    if (verdict === "MATCH" && (basis === "pdq" || basis === "sscd") && performed.includes(basis)) return verdict;
    if (verdict === "NO_MATCH" && (receipt.requiresSSCD === false || performed.includes("sscd"))) return verdict;
  } else if (performed.length === 1 && performed[0] === "face") {
    if ((verdict === "MATCH" && basis === "face") || verdict === "NO_MATCH" || verdict === "NO_FACE") return verdict;
  }
}
