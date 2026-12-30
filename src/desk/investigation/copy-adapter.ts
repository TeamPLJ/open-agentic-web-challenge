import { usable, type DeviceModule, type LocalScope, type Progress, type Receipt } from "./device.ts";
import type { ImageResult } from "./photographs.ts";
import { preparePublicModels } from "./public-models.ts";
import { expireAt } from "./checks.ts";
import { normalizeCopy } from "../../platform/compare/normalize.ts";
import { isExactText } from "../eligibility/check-eligibility.ts";

/** No face or submission operation exists on this interface. K01/K05 own
 * the implementation, verified module identity, thresholds and feature data. */
export type CopyCore = {
  approved(): { ready: boolean; copyValidation: boolean; modelVersion: string; installed: string; requiresSSCD: boolean };
  loadSSCD(bytes: ArrayBuffer, signal: AbortSignal): Promise<void>;
  prepareCopy(bytes: Uint8Array, scope: LocalScope, signal: AbortSignal, sscdLoaded: boolean,
    onTileProgress?: (value: { done: number; total: number }) => void): Promise<{
    receipt: Receipt; accepted: boolean; tiles_pending?: Promise<boolean>;
  }>;
  freeOriginal(scope: LocalScope): Promise<{ original_destroyed: boolean }>;
  compareCopy(bytes: Uint8Array, receipt: Receipt, signal: AbortSignal): Promise<ImageResult>;
  dispose(scope: LocalScope): void;
};
type Entry = { receipt?: Receipt; digest?: Uint8Array; scope: LocalScope; cancel?: () => void;
  stop: AbortController; sscdLoaded: boolean };

function same(a: LocalScope, b: LocalScope) {
  return a.grant === b.grant && a.caseId === b.caseId && a.kind === b.kind && a.material === b.material;
}
async function digest(bytes: Uint8Array) {
  const clone = new Uint8Array(bytes);
  try { return new Uint8Array(await crypto.subtle.digest("SHA-256", clone)); }
  finally { clone.fill(0); }
}

export function copyAdapter(core: CopyCore): DeviceModule & {
  prepareCopy(scope: LocalScope, bytes: Uint8Array, progress?: Progress): Promise<boolean>; dispose(scope: LocalScope): void;
} {
  const entries = new Map<string, Entry>();
  function dispose(scope: LocalScope) {
    const entry = entries.get(scope.grant);
    if (!entry || !same(scope, entry.scope)) return;
    entries.delete(scope.grant);
    entry.cancel?.();
    entry.stop.abort();
    entry.digest?.fill(0);
    entry.receipt = undefined;
    try { core.dispose({ ...entry.scope }); } catch { /* access is already revoked */ }
  }
  function current(scope: LocalScope) {
    const entry = entries.get(scope.grant);
    if (!entry?.receipt || !same(scope, entry.scope)) return;
    let config;
    try { config = core.approved(); } catch { dispose(scope); return; }
    if (config.ready !== true || config.copyValidation !== true || config.modelVersion !== config.installed ||
        entry.receipt.requiresSSCD !== config.requiresSSCD ||
        entry.receipt.evaluation.modelVersion !== config.installed || !usable(scope, entry.receipt, Date.now())) {
      dispose(scope);
      return;
    }
    return structuredClone(entry.receipt);
  }
  async function prepareCopy(requested: LocalScope, bytes: Uint8Array, progress?: Progress) {
    const scope = { ...requested };
    if (scope.kind !== "COPY" || !scope.caseId || !scope.material || !scope.grant || !bytes.length ||
        bytes.length > 10 * 1024 * 1024 || entries.has(scope.grant)) {
      bytes.fill(0);
      return false;
    }
    const entry: Entry = { scope, stop: new AbortController(), sscdLoaded: false };
    entries.set(scope.grant, entry);
    const { signal } = entry.stop;
    const clear = () => bytes.fill(0);
    signal.addEventListener("abort", clear, { once: true });
    let accepted = false;
    let released = false;
    let intake = false;
    let limited = false;
    let preparingModel = true;
    let receipt: Receipt | undefined;
    try {
      const config = { ...core.approved() };
      if (config.ready !== true || config.copyValidation !== true || !isExactText(config.modelVersion) ||
          typeof config.requiresSSCD !== "boolean" || config.modelVersion !== config.installed) throw Error();
      const live = () => {
        const now = core.approved();
        return !signal.aborted && now.ready === true && now.copyValidation === true && now.modelVersion === config.modelVersion &&
          now.installed === config.installed && now.requiresSSCD === config.requiresSSCD;
      };
      if (config.requiresSSCD) progress?.("MODELS");
      try {
        await preparePublicModels({ ...config, purpose: "COPY", needSSCD: config.requiresSSCD, current: live, signal, progress },
          async (name, data) => {
            if (name !== "sscd") throw Error();
            await core.loadSSCD(data, signal);
            entry.sscdLoaded = true;
          });
      } catch {
        // Even if SSCD cannot be loaded, an independently validated PDQ
        // candidate remains useful. A partial negative must stay on hold.
        entry.sscdLoaded = false;
        if (!config.requiresSSCD || !live()) throw Error();
        limited = true;
      }
      if (!live()) throw Error();
      preparingModel = false;
      progress?.("REGISTER");
      // Only the tab processes the permitted original. Use the same public
      // SMALL transform as the platform. No fingerprint crosses the boundary.
      let normalized: Uint8Array | undefined;
      try { normalized = await normalizeCopy(bytes, signal); }
      catch { signal.throwIfAborted(); } // Other formats allow only exact byte equality.
      let identity: Uint8Array;
      try {
        if (!live()) throw Error();
        identity = await digest(normalized ?? bytes);
      } finally { normalized?.fill(0); }
      if (!live()) { identity.fill(0); throw Error(); }
      entry.digest = identity;
      intake = true;
      const prepared = await core.prepareCopy(bytes, { ...scope }, signal, entry.sscdLoaded, ({ done, total }) => {
        if (!signal.aborted && !entry.receipt && Number.isSafeInteger(done) && Number.isSafeInteger(total) &&
            done >= 0 && total > 0 && done <= total) progress?.("TILES", done, total);
      });
      // K01 may still be calculating tiles. Observe failure even if the receipt is unusable.
      const tiles = prepared.tiles_pending;
      if (tiles !== undefined && typeof tiles?.then !== "function") throw Error();
      const completed = tiles?.catch(() => false);
      receipt = structuredClone(prepared.receipt);
      if (!live() || !usable(scope, receipt, Date.now()) || receipt.evaluation.modelVersion !== config.modelVersion ||
          receipt.requiresSSCD !== config.requiresSSCD) throw Error();
      entry.cancel = expireAt(receipt.expiresAt, () => dispose(scope));
      let finished = prepared.tiles_pending === undefined;
      if (completed) {
        // Some workers never settle a cancelled tile task. Do not retain the
        // original or block release while waiting for their acknowledgement.
        const stopped = new Promise<false>(done => {
          if (signal.aborted) done(false);
          else signal.addEventListener("abort", () => done(false), { once: true });
        });
        finished = await Promise.race([completed, stopped]) === true;
      }
      accepted = live() && prepared.accepted === true && finished;
    } catch { accepted = false; }
    finally {
      clear();
      signal.removeEventListener("abort", clear);
      if (intake) {
        try { released = (await core.freeOriginal({ ...scope })).original_destroyed === true; }
        catch { released = false; }
      }
    }
    if (!accepted || !released || !receipt || signal.aborted || !usable(scope, receipt, Date.now())) {
      if (entries.get(scope.grant) === entry) dispose(scope);
      progress?.(receipt && Date.now() >= receipt.expiresAt ? "REGISTRATION_EXPIRED" :
        preparingModel ? "MODEL_FAILED" : "REGISTRATION_FAILED");
      return false;
    }
    entry.receipt = receipt;
    const ready = !!current(scope);
    if (ready && limited) progress?.("COPY_LIMITED");
    return ready;
  }
  function valid(receipt: Receipt, signal: AbortSignal) {
    const latest = current(receipt.scope);
    return !signal.aborted && latest && usable(latest.scope, receipt, Date.now()) &&
      latest.revision === receipt.revision && latest.reference.ref === receipt.reference.ref &&
      latest.evaluation.modelVersion === receipt.evaluation.modelVersion &&
      latest.requiresSSCD === receipt.requiresSSCD && latest.expiresAt === receipt.expiresAt;
  }
  return { current, prepareCopy, dispose, destroy: dispose,
    compare: async () => { throw Error("Processed image required"); },
    photos: {
      async identical(bytes, receipt, signal) {
        const expected = entries.get(receipt.scope.grant)?.digest;
        if (!expected || !valid(receipt, signal)) return false;
        const actual = await digest(bytes);
        try { return !!valid(receipt, signal) && actual.every((value, i) => value === expected[i]); }
        finally { actual.fill(0); }
      },
      async compareCopy(bytes, receipt, signal) {
        if (!valid(receipt, signal)) throw Error("Reference expired");
        const entry = entries.get(receipt.scope.grant)!;
        const result = await core.compareCopy(bytes, receipt, AbortSignal.any([signal, entry.stop.signal]));
        if (!valid(receipt, signal)) throw Error("Reference expired");
        if (!entries.get(receipt.scope.grant)?.sscdLoaded && result.performed.includes("sscd")) {
          throw Error("Unverified SSCD result");
        }
        return result;
      },
    } };
}
