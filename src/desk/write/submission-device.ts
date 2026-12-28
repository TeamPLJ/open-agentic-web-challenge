import { browserEngine as faceEngine } from "../../match/face/browser-engine.ts";
import { faceCore } from "../../match/face/face-core.ts";
import { browserEngine as copyEngine } from "../../match/hash/browser-engine.ts";
import { copyCore } from "../../match/hash/copy-core.ts";
import { preparePublicModels } from "../investigation/public-models.ts";
import { usable, type LocalScope } from "../investigation/device.ts";
import { selectRow, type Scope, type Proof, type Row, type Purpose } from "./material.ts";
import type { Device } from "./reference-flow.ts";

import { kit } from "./sample-kit.ts";

export function sampleRef(purpose: Purpose, reason: string, ids: string[]) {
  if (purpose === "HASH" && ids.length === 1) {
    if (reason === "NCII" && ids[0] === kit.scene) return "H1";
    if (reason === "SYNTHETIC" && ids[0] === kit.original) return "H2";
  }
  const faces = new Set<string>([kit["face-1"], kit["face-2"], kit["face-3"]]);
  if (purpose === "PROTECT" && ids.length >= 2 && ids.every(id => faces.delete(id))) {
    if (reason === "SYNTHETIC") return "T1";
    if (reason === "IMPERSONATION") return "T2";
  }
}

export type Inputs = { selectSamples?: (purpose: Purpose, files: File[]) => () => void };
type Active = { dispose(): void; read?: () => Proof | undefined };
export function submissionDevice(): Device & Inputs {
  const active = new Map<string, Active>();
  const pending = new Map<Purpose, File[]>();
  let revision = 0;
  function destroy(id: string) {
    const task = active.get(id);
    active.delete(id);
    task?.dispose();
  }
  async function prepare(scope: Scope, row: Row, signal: AbortSignal) {
    const { purpose, reason, context, grant, site, caseId, answerVersion } = scope;
    const files = pending.get(purpose);
    pending.delete(purpose);
    const id = grant.grant;
    const selected = selectRow(scope);
    if (signal.aborted || active.has(id) || !selected || selected.ref !== row.ref ||
        selected.version !== row.version || selected.expiresAt !== row.expiresAt ||
        selected.reason !== row.reason || !files?.length || files.length > 3 ||
        files.some(file => !file.size || file.size > 10485760 || file.type !== "image/jpeg")) return;
    const bytes: Uint8Array<ArrayBuffer>[] = [];
    const stop = new AbortController();
    const task: Active = { dispose: () => stop.abort() };
    active.set(id, task);
    const cancel = () => { if (active.get(id) === task) destroy(id); };
    signal.addEventListener("abort", cancel, { once: true });
    const deadline = Math.min(Date.parse(row.expiresAt), grant.expiresAt ? Date.parse(grant.expiresAt) : Infinity);
    const timer = setTimeout(cancel, Math.max(0, deadline - Date.now()));
    const live = () => active.get(id) === task && !signal.aborted && Date.now() < deadline;
    let release = () => {};
    task.dispose = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", cancel);
      stop.abort();
      bytes.forEach(a => a.fill(0));
      release();
    };
    try {
      const ids: string[] = [];
      for (const file of files) {
        if (!live()) return;
        const a = new Uint8Array(await file.arrayBuffer());
        bytes.push(a);
        if (!live()) return;
        const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", a));
        ids.push(Array.from(hash, b => b.toString(16).padStart(2, "0")).join(""));
      }
      const ref = sampleRef(purpose, reason, ids);
      if (!live() || !ref || ref !== selected.ref) return;
      const binding = { caseId, site, account: context.account, session: context.session,
        grant: id, answerVersion, tag: context.tag, row: { ...row } };
      const base = { binding, result: { ref, purpose, released: true }, allowed: true,
        consented: true, revision: ++revision, expiresAt: new Date(deadline).toISOString() };
      const request = stop.signal;
      if (purpose === "HASH") {
        const core = copyCore(copyEngine);
        const config = core.approved();
        const current = () => {
          const now = core.approved();
          return live() && now.ready && now.copyValidation && now.requiresSSCD &&
            now.modelVersion === now.installed && now.modelVersion === config.modelVersion;
        };
        await preparePublicModels({ ...config, purpose, needSSCD: true, current, signal: request },
          async (name, data) => { if (name !== "sscd") throw Error(); await core.loadSSCD(data, request); });
        if (!current()) return;
        const local: LocalScope = { caseId, grant: id, material: ref, kind: "COPY" };
        release = () => core.dispose(local);
        const result = await core.prepareCopy(bytes[0], local, request, true);
        const { receipt } = result;
        const tiled = await result.tiles_pending;
        if (!result.accepted || tiled !== true || !current() || !(await core.freeOriginal(local)).original_destroyed ||
            receipt.requiresSSCD !== true || receipt.evaluation.modelVersion !== config.modelVersion) return;
        task.read = () => current() && usable(local, receipt, Date.now()) ? {
          ...base, source: "COPY", modelVersion: config.modelVersion, loader: { ...receipt.evaluation },
          evaluation: { ...receipt.evaluation, copyValidation: true },
        } : undefined;
      } else {
        const core = faceCore(faceEngine);
        const config = core.approved();
        const current = () => {
          const now = core.approved();
          return live() && now.ready && now.faceValidation && now.modelVersion === now.installed &&
            now.modelVersion === config.modelVersion;
        };
        const loaded = new Set<string>();
        await preparePublicModels({ ...config, purpose, current, signal: request }, async (name, data) => {
          if (name === "sscd") throw Error();
          await core.loadModel(name, data, request);
          loaded.add(name);
        });
        if (!current() || loaded.size !== 3) return;
        const { case_id: cid } = await core.createCase({ consent: true }, request);
        release = () => core.destroy(cid);
        if (!current()) return;
        const records = [];
        for (const a of bytes) {
          const file = new Blob([a]);
          a.fill(0);
          const record = await core.intake(cid, file, "reference", "face", request);
          if (!current() || !record.accepted || !record.original_destroyed || record.faces !== 1) return;
          records.push(record);
        }
        const recordIds = records.map(r => r.record_id);
        if (new Set(recordIds).size !== records.length) return;
        await core.makeRecord(cid, request);
        const loader = { module: "FACE" as const, ready: true, modelVersion: config.modelVersion };
        const proof: Proof = { ...base, source: "SELF", screenConsent: true, modelVersion: config.modelVersion,
          loader, evaluation: { ...loader }, records, template: { from_records: records.length, recordIds } };
        task.read = () => {
          const status = core.faceStatus(cid);
          if (current() && status?.case_id === cid && status.from_records === records.length &&
              status.expires_in > 0 && status.expiresAt > Date.now()) return structuredClone(proof);
        };
      }
    } finally {
      bytes.forEach(a => a.fill(0));
      if (!live()) release();
      else if (!task.read) destroy(id);
    }
  }
  return {
    selectSamples(purpose, files) {
      pending.set(purpose, files);
      return () => { if (pending.get(purpose) === files) pending.delete(purpose); };
    },
    prepare, destroy, current: id => active.get(id)?.read?.(),
  };
}
