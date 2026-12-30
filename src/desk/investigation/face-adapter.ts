import type { Quality } from "../../platform/compare/contracts.ts";
import { isExactText } from "../eligibility/check-eligibility.ts";
import { expireAt } from "./checks.ts";
import { usable, type DeviceModule, type LocalScope, type Progress, type Receipt } from "./device.ts";
import type { ImageResult } from "./photographs.ts";
import { preparePublicModels } from "./public-models.ts";

type FaceModel = "det" | "auraface" | "sface";
type Status = { case_id: string; from_records: number; expires_in: number; expiresAt: number };

/** K02 owns pixels, template and thresholds. There is no submission or copy operation here. */
export type FaceCore = {
  approved(): { ready: boolean; faceValidation: boolean; modelVersion: string; installed: string };
  loadModel(name: FaceModel, bytes: ArrayBuffer, signal: AbortSignal): Promise<void>;
  createCase(options: { consent: true }, signal: AbortSignal): Promise<{ case_id: string; ttl_sec: number }>;
  intake(cid: string, photo: Blob, name: string, mode: "face", signal: AbortSignal): Promise<{
    accepted: boolean; faces: number; original_destroyed: boolean; record_id: string;
  }>;
  makeRecord(cid: string, signal: AbortSignal): Promise<unknown>;
  faceStatus(cid: string): Status | undefined;
  compareFaces(bytes: Uint8Array, receipt: Receipt, signal: AbortSignal, onRecheck?: () => void): Promise<ImageResult>;
  destroy(cid: string): void;
};

type Entry = {
  scope: LocalScope; stop: AbortController; cid?: string; receipt?: Receipt;
  cancel?: () => void; progress?: Progress;
};

export function faceAdapter(core: FaceCore, prepare = preparePublicModels) {
  const entries = new Map<string, Entry>();
  let revision = 0;

  function lookup(scope: LocalScope) {
    const entry = entries.get(scope.grant);
    if (entry && scope.kind === "FACE_PAST" && entry.scope.caseId === scope.caseId &&
        entry.scope.material === scope.material) return entry;
  }

  function destroy(scope: LocalScope) {
    const entry = lookup(scope);
    if (!entry) return;
    entries.delete(scope.grant);
    entry.cancel?.();
    entry.stop.abort();
    if (entry.cid) {
      try { core.destroy(entry.cid); } catch { /* already inaccessible */ }
    }
  }

  function approved(version: string) {
    const now = core.approved();
    return now.ready === true && now.faceValidation === true && isExactText(version) &&
      now.modelVersion === version && now.installed === version;
  }

  function current(scope: LocalScope) {
    const entry = lookup(scope);
    if (!entry?.receipt || !entry.cid) return;
    const receipt = entry.receipt;
    try {
      const status = core.faceStatus(entry.cid);
      if (status && status.case_id === entry.cid && status.from_records === receipt.reference.from_records &&
          status.expiresAt === receipt.expiresAt && approved(receipt.evaluation.modelVersion)) {
        receipt.reference.expires_in = status.expires_in;
        if (!entry.stop.signal.aborted && usable(scope, receipt, Date.now())) return structuredClone(receipt);
      }
    } catch { /* the vault may already have expired */ }
    destroy(scope);
  }

  async function prepareFaces(requested: LocalScope, photos: Uint8Array[], progress?: Progress) {
    const scope = { ...requested };
    const clear = () => { for (const photo of photos) photo.fill(0); };
    if (scope.kind !== "FACE_PAST" || !scope.caseId || !scope.grant || !scope.material ||
        entries.has(scope.grant) || photos.length < 2 || photos.some(p => !p.length || p.length > 10 * 1024 * 1024)) {
      clear();
      return false;
    }
    const entry: Entry = { scope, stop: new AbortController(), progress };
    entries.set(scope.grant, entry);
    const { signal } = entry.stop;
    signal.addEventListener("abort", clear, { once: true });
    let deadline: number | undefined;
    let failure: "MODEL_FAILED" | "REGISTRATION_FAILED" | "PHOTO_REJECTED" = "MODEL_FAILED";
    try {
      const { modelVersion } = core.approved();
      const live = () => !signal.aborted && approved(modelVersion);
      if (!live()) throw Error();
      progress?.("MODELS");
      const loaded = new Set<FaceModel>();
      await prepare({ purpose: "FACE_PAST", ready: true, modelVersion, installed: modelVersion, signal, current: live, progress },
        async (name, bytes) => {
          if (!live() || name === "sscd") throw Error();
          await core.loadModel(name, bytes, signal);
          loaded.add(name);
        });
      if (!live() || loaded.size !== 3) throw Error();
      failure = "REGISTRATION_FAILED";
      progress?.("REGISTER", 0, photos.length);
      const created = await core.createCase({ consent: true }, signal);
      const cid = created.case_id;
      if (signal.aborted) {
        if (cid) core.destroy(cid);
        return false;
      }
      entry.cid = cid;
      if (!live() || typeof cid !== "string" || !/^[a-f0-9]{16}$/.test(cid) ||
          !Number.isSafeInteger(created.ttl_sec) || created.ttl_sec <= 0) throw Error();
      deadline = Date.now() + created.ttl_sec * 1000;
      entry.cancel = expireAt(deadline, () => destroy(scope));
      const ids = new Set<string>();
      for (const photo of photos) {
        if (!live() || Date.now() >= deadline) throw Error();
        // The original file name never enters K02 or a worker.
        const blob = new Blob([photo.buffer instanceof ArrayBuffer ? new Uint8Array(photo.buffer, photo.byteOffset, photo.length)
          : new Uint8Array(photo)]);
        photo.fill(0);
        const result = await core.intake(cid, blob, "reference", "face", signal);
        if (!live() || Date.now() >= deadline) throw Error();
        if (result.accepted !== true || result.faces !== 1) {
          failure = "PHOTO_REJECTED";
          throw Error();
        }
        if (result.original_destroyed !== true || !isExactText(result.record_id) || ids.has(result.record_id)) throw Error();
        ids.add(result.record_id);
        progress?.("REGISTER", ids.size, photos.length);
      }
      if (!live() || Date.now() >= deadline) throw Error();
      await core.makeRecord(cid, signal);
      if (!live()) throw Error();
      const status = core.faceStatus(cid);
      if (!status || status.case_id !== cid || status.from_records !== ids.size ||
          !Number.isSafeInteger(status.expires_in) || status.expires_in <= 0 ||
          status.expires_in > created.ttl_sec || status.expiresAt > deadline) throw Error();
      entry.receipt = {
        scope, revision: ++revision, expiresAt: status.expiresAt,
        evaluation: { module: "FACE", ready: true, modelVersion },
        reference: { ref: crypto.randomUUID(), module: "FACE", modelVersion, installed: modelVersion,
          source: "SELF", purpose: "FACE_PAST", allowed: true, consented: true, released: true, ready: true,
          faces: 1, case_id: cid, from_records: ids.size, expires_in: status.expires_in },
      };
      if (!current(scope)) throw Error();
      entry.cancel();
      entry.cancel = expireAt(status.expiresAt, () => destroy(scope));
      return true;
    } catch {
      if (lookup(scope) === entry) destroy(scope);
      progress?.(deadline !== undefined && Date.now() >= deadline ? "REGISTRATION_EXPIRED" : failure);
      return false;
    } finally {
      signal.removeEventListener("abort", clear);
      clear();
    }
  }

  return { prepareFaces, current, destroy,
    compare: async () => { throw Error("Processed image required"); },
    photos: {
      async compareFaces(bytes, receipt, signal, quality?: Quality): Promise<ImageResult> {
        const { scope } = receipt;
        const entry = lookup(scope);
        const valid = () => {
          const latest = current(scope);
          return !signal.aborted && latest && usable(latest.scope, receipt, Date.now()) && latest.revision === receipt.revision &&
            latest.reference.ref === receipt.reference.ref && latest.reference.case_id === receipt.reference.case_id &&
            latest.evaluation.modelVersion === receipt.evaluation.modelVersion && latest.expiresAt === receipt.expiresAt;
        };
        if (!entry || !valid()) throw Error("Reference expired");
        const life = AbortSignal.any([signal, entry.stop.signal]);
        let comparing = true;
        try {
          const result = await core.compareFaces(bytes, receipt, life, () => {
            if (comparing && valid()) entry.progress?.("RECHECK");
          });
          if (!valid()) throw Error("Reference expired");
          // Only the two-size platform reader can act on a quality retry.
          // Preserve the original comparison contract for single-image consumers.
          if (quality === undefined && result.retry) {
            const { retry, ...comparison } = result;
            return comparison;
          }
          return result;
        } finally { comparing = false; }
      },
    } } satisfies DeviceModule;
}
