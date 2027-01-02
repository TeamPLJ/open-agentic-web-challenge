import { checkBudget, type BudgetInput, type Usage } from "../../runtime/engine/check-budget.ts";
import type { Row } from "../candidates/dedup-candidate.ts";
import { isExactText } from "../eligibility/check-eligibility.ts";
import { issueGrant, type Grant } from "../grants/issue-grant.ts";
import { discardGrant } from "../grants/discard-grant.ts";
import { withdrawGrant } from "../revoke/withdraw-grant.ts";
import { planNextAction } from "../planner/plan-next-action.ts";
import { discardWork, nextPhoto, type Finding, type ReceivePhoto, type Work } from "./photographs.ts";
import {
  Device, usable, verdict, type Choice, type DeviceModule, type Kind, type LocalScope, type Progress, type Receipt,
} from "./device.ts";

export type Budget = Omit<BudgetInput, "remoteStep"> & { extendable?: (keyof Usage)[] };
type Source = { site: string; account: string; session: string; expires: number; valid: () => boolean };
type FaceAccess = { grant: Grant; valid: () => boolean; cancel: () => void };
type Permission = {
  lifetime: AbortController; preparing?: boolean; registered?: string; progress?: Progress;
  content?: string;
  scope: LocalScope; face?: Map<string, FaceAccess>; owner: DeviceModule;
  expiry?: { at: number; cancel: () => void };
};
type Done = "MATCH" | "NO_MATCH" | "NO_FACE";
type Reason = "NOT_READY" | "NO_CONSENT" | "MATERIAL" | "CHANGED" | "UNKNOWN" | "BUDGET" | "LIMIT" | "RUNNING" | "PENDING" | "ERROR" | "HOLD";
type Job = {
  work?: Work; paused?: boolean; finding?: Finding; same?: boolean;
  site: string; stamp: string; controller: AbortController; finished: Promise<Done | undefined>;
  result?: Done; failed?: boolean;
};
type Identity = { candidateRef: string; version: number; kind: Kind };
type Ready = { receipt: Receipt; module: DeviceModule; stamp: string; permission: Permission };

/** A timeout may fire early and has a signed 32-bit delay. Always use the
 * absolute deadline, including when resuming a suspended tab. */
export function expireAt(at: number, expire: () => void) {
  let cancelled = false;
  let timer: ReturnType<typeof setTimeout>;
  function schedule() {
    timer = setTimeout(() => {
      if (cancelled) return;
      if (Date.now() < at) schedule();
      else expire();
    }, Math.max(1, Math.min(2_147_483_647, at - Date.now())));
    (timer as unknown as { unref?: () => void }).unref?.();
  }
  schedule();
  return () => { cancelled = true; clearTimeout(timer); };
}

export function retire(grant: Grant) {
  if ("active" in withdrawGrant({ withdraw: true, grant: grant.grant, current: grant.grant })) {
    const cleared = discardGrant({ issued: grant, derived: [], answers: [], approvals: [], revoked: [] });
    delete grant.session;
    delete grant.account;
    Object.assign(grant, cleared.issued);
  }
}

/** One instance per intake. A candidate id is issued once, by this tab. */
export function localChecks(caseId: string, current: (ref: string) => Row | undefined,
  invalidate: (candidate: string, kind: Kind) => void, device = new Device()) {
  const requested = new Set<Kind>();
  let selection = new AbortController();
  // Per investigation, never exported as a photo identifier. A new material
  // UUID alone says nothing about the bytes submitted for registration.
  const salt = crypto.getRandomValues(new Uint8Array(16));
  async function contentKey(photos: Uint8Array[]) {
    try {
      const hashes = await Promise.all(photos.map(photo => {
        const bytes = new Uint8Array(salt.length + photo.byteLength);
        bytes.set(salt);
        bytes.set(photo, salt.length);
        try { return crypto.subtle.digest("SHA-256", bytes); }
        finally { bytes.fill(0); }
      }));
      return hashes.map(hash => String.fromCharCode(...new Uint8Array(hash))).join("");
    } catch { return undefined; }
  }
  const waiting = new Map<Kind, "MATERIAL" | "NOT_READY">();
  const permissions = new Map<Kind, Permission>();
  const jobs = new Map<Kind, Map<string, Job>>([["COPY", new Map()], ["FACE_PAST", new Map()]]);
  const unsubscribe = device.onChange(kind => {
    if (permissions.has(kind) || waiting.has(kind)) unavailable(kind, device.installed(kind) ? "MATERIAL" : "NOT_READY");
  });

  function drop(ref: string, kind: Kind) {
    const group = jobs.get(kind)!;
    const job = group.get(ref);
    if (!job) return;
    group.delete(ref);
    if (job.work) discardWork(job.work);
    job.controller.abort();
    invalidate(ref, kind);
  }

  function withdraw(kind: Kind) {
    const changed = selection;
    selection = new AbortController();
    changed.abort();
    waiting.delete(kind);
    const old = permissions.get(kind);
    permissions.delete(kind);
    old?.expiry?.cancel();
    for (const ref of jobs.get(kind)!.keys()) drop(ref, kind);
    if (!old) return;
    old.lifetime.abort();
    for (const access of old.face?.values() ?? []) {
      access.cancel();
      retire(access.grant);
    }
    old.face?.clear();
    // Deny any further use before asking the core to stop outstanding work.
    try { old.owner.destroy({ ...old.scope }); } catch { /* remain revoked */ }
  }

  // A lookup may be withdrawn independently. The original account and session must still be
  // current for each face grant, even between withdrawal and a later public authorization.
  function refreshFace() {
    const access = permissions.get("FACE_PAST")?.face;
    if (!access) return;
    for (const [site, entry] of access) {
      if (entry.valid()) continue;
      access.delete(site);
      entry.cancel();
      retire(entry.grant);
      for (const [ref, job] of jobs.get("FACE_PAST")!) if (job.site === site) drop(ref, "FACE_PAST");
    }
    if (!access.size) withdraw("FACE_PAST");
  }

  function unavailable(kind: Kind, reason: "NOT_READY" | "MATERIAL") {
    withdraw(kind);
    waiting.set(kind, reason);
    return reason;
  }

  function request(kind: Kind, choice: Choice, sources: Source[]) {
    if (kind !== "COPY" && kind !== "FACE_PAST") return;
    withdraw(kind);
    requested.add(kind);
    if (choice?.consented !== true || (kind === "COPY" ? choice.source !== "COPY" :
      choice.source !== "SELF" || choice.direct !== true)) return;
    const owner = device.installed(kind);
    if (!owner || !isExactText(choice.material)) {
      // The user can choose the check before a module exists. A choice by itself is not a grant.
      waiting.set(kind, owner ? "MATERIAL" : "NOT_READY");
      return;
    }
    const scope = { caseId, grant: crypto.randomUUID(), material: choice.material, kind };
    const lifetime = new AbortController();
    if (kind === "COPY") {
      // A tab-only copyScope belongs to the case and material. Each candidate must independently
      // pass current() for its own site. Losing a source cancels its jobs, not this consent.
      permissions.set(kind, { scope, lifetime, owner });
    } else {
      const face = new Map<string, FaceAccess>();
      for (const { site, account, session, valid, expires } of sources) {
        if (!valid()) continue;
        const grant = issueGrant({ caseId, sites: [site], account, session, grant: crypto.randomUUID(),
          purposes: ["FACE_PAST"], consents: { pastFace: true } });
        if (!grant.active) continue;
        face.set(site, { grant, valid, cancel: expireAt(expires, refreshFace) });
      }
      if (!face.size) return;
      permissions.set(kind, { scope, face, lifetime, owner });
    }
    return lifetime.signal;
  }

  function identity(receipt: Receipt) {
    return JSON.stringify([receipt.revision, receipt.reference.ref, receipt.evaluation.modelVersion,
      receipt.expiresAt, receipt.requiresSSCD, receipt.reference.case_id ?? receipt.reference.toolResults?.created.case_id]);
  }

  function setDeadline(permission: Permission, at: number) {
    if (at >= (permission.expiry?.at ?? Infinity)) return;
    permission.expiry?.cancel();
    permission.expiry = { at, cancel: expireAt(at, () => unavailable(permission.scope.kind, "MATERIAL")) };
  }

  function inspect(kind: Kind, site: string, row?: Row): Ready | Reason {
    if (kind === "FACE_PAST") refreshFace();
    const missing = waiting.get(kind);
    if (missing) return missing;
    const permission = permissions.get(kind);
    if (!permission || (kind === "FACE_PAST" && !permission.face?.get(site)?.grant.active)) return "NO_CONSENT";
    const { scope } = permission;
    if (permission.preparing) return "RUNNING";
    const deadline = permission.expiry?.at ?? Infinity;
    if (deadline <= Date.now()) return unavailable(kind, "MATERIAL");
    try {
      const module = device.installed(kind);
      if (module !== permission.owner) return unavailable(kind, "NOT_READY");
      const receipt = structuredClone(module.current({ ...scope }));
      if (!receipt) return permission.registered ? unavailable(kind, "MATERIAL") : "MATERIAL";
      const now = Date.now();
      if (deadline <= now || receipt.expiresAt <= now) return unavailable(kind, "MATERIAL");
      if (!usable(scope, receipt, now) || (permission.registered && identity(receipt) !== permission.registered)) {
        return unavailable(kind, "NOT_READY");
      }
      // A changing TTL cannot prolong this consent. Re-read the live status again on completion.
      setDeadline(permission, receipt.expiresAt);
      const stamp = JSON.stringify([row?.key, row?.version, scope.grant, scope.material, identity(receipt)]);
      return { module, receipt, stamp, permission };
    } catch { return permission.registered ? unavailable(kind, "NOT_READY") : "UNKNOWN"; }
  }

  // Only a live registration with verified input bytes can suppress work.
  function checkBasis(site: string) {
    if (!requested.size) return;
    const parts = [];
    for (const kind of [...requested].sort()) {
      const ready = inspect(kind, site);
      if (typeof ready === "string" || !ready.permission.content) return;
      const { permission, receipt } = ready;
      parts.push([kind, receipt.evaluation.modelVersion, receipt.requiresSSCD, permission.content]);
    }
    return { key: JSON.stringify(parts), signal: selection.signal };
  }

  function stage(ref: string, kind: Kind, budget: Budget): Reason | "PHOTO_BUDGET" | Job | (Ready & { row: Row }) {
    const row = current(ref);
    if (!row || !requested.has(kind)) return "CHANGED";
    const ready = inspect(kind, row.key[1], row);
    const job = jobs.get(kind)!.get(ref);
    if (job && (typeof ready === "string" || job.stamp !== ready.stamp)) drop(ref, kind);
    else if (job && !job.paused) return job;
    if (typeof ready === "string") return ready;
    const allowance = checkBudget({ ...budget, remoteStep: false });
    if (budget.restored !== false) return "LIMIT";
    if (!("allowed" in allowance)) {
      if (allowance.state !== "OVER_BUDGET" || !allowance.limit ||
          !budget.extendable?.includes(allowance.limit)) return "LIMIT";
      return ready.module.photos ? "PHOTO_BUDGET" : "BUDGET";
    }
    if (kind === "FACE_PAST") {
      const face = ready.permission.face!.get(row.key[1])!.grant;
      const plan = planNextAction({ caseId, site: row.key[1], available: [row.key[1]], sites: face.sites,
        active: face.active, purposes: face.purposes, clue: "PAST", ready: true, candidateRef: ref,
        candidates: [row], remaining: allowance.remaining, localBudget: budget });
      if (!("action" in plan) || plan.action !== "match_past") return "NO_CONSENT";
    }
    return { ...ready, row };
  }

  function run(ref: string, kind: Kind, budget: Budget, receive?: ReceivePhoto): Promise<Done | undefined> {
    const state = stage(ref, kind, budget);
    if (typeof state === "string") return Promise.resolve(undefined);
    if ("finished" in state) return state.finished;
    const { row, receipt, module, stamp } = state;
    const group = jobs.get(kind)!;
    const previous = group.get(ref);
    const controller = new AbortController();
    const { signal } = controller;
    let resolve!: (result: Done | undefined) => void;
    const promise = new Promise<Done | undefined>(done => { resolve = done; });
    const job: Job = { site: row.key[1], controller, stamp, finished: promise };
    if (module.photos) job.work = previous?.work ?? { quality: "SMALL" };
    if (previous) previous.controller.abort();
    group.set(ref, job);
    signal.addEventListener("abort", () => resolve(undefined), { once: true });
    // Reserve before starting the job. Late completion may never replace a newer job.
    void (async () => {
      try {
        const valid = () => {
          const latest = current(ref);
          const actual = latest && inspect(kind, latest.key[1], latest);
          return !signal.aborted && group.get(ref) === job && !!actual && typeof actual !== "string" && actual.stamp === stamp;
        };
        if (module.photos && job.work) {
          if (!receive || !valid()) return;
          state.permission.progress?.("COMPARE");
          const checked = await receive({ row: structuredClone(row), receipt: structuredClone(receipt),
            current: valid, signal, engine: module.photos, work: job.work });
          if (!valid()) {
            if (group.get(ref) === job) drop(ref, kind);
            return;
          }
          if (checked === "PAUSED") {
            job.paused = true;
            return;
          }
          job.finding = checked.finding;
          job.same = checked.same && kind === "COPY" && checked.finding.code === "MATCH";
          const code = checked.finding.code;
          if (code !== "HOLD" && code !== "ERROR") job.result = code;
          return;
        }
        const result = await module.compare(structuredClone(row), structuredClone(receipt), signal);
        const latest = current(ref);
        const actual = latest && inspect(kind, latest.key[1], latest);
        if (signal.aborted || group.get(ref) !== job) return;
        if (!actual || typeof actual === "string" || actual.stamp !== stamp) return drop(ref, kind);
        job.result = verdict(receipt, result);
      } catch { /* an unknown error is held, not retried on every proposal */ }
      finally {
        if (job.work && !job.paused) discardWork(job.work);
        job.failed = !job.result && !job.paused;
        resolve(job.result);
        // A changed post cancels just this job, not the registered reference.
        if (!state.permission.lifetime.signal.aborted && (!group.has(ref) || group.get(ref) === job))
          state.permission.progress?.("READY");
      }
    })();
    return promise;
  }

  function progress(rows: Row[], budget: Budget) {
    const performed: (Identity & { result: Done; finding?: Finding })[] = [];
    const skipped: (Identity & { reason: Reason; next?: ReturnType<typeof nextPhoto>; missing?: "SSCD"; review?: Finding["review"] })[] = [];
    for (const { candidate: ref, version } of rows) {
      for (const kind of requested) {
        const id = { candidateRef: ref, version, kind };
        const state = stage(ref, kind, budget);
        if (state === "PHOTO_BUDGET") {
          // Even before a job exists this is a remote photo operation. D17
          // must check its scope and remaining calls before offering more time.
          const work = jobs.get(kind)?.get(ref)?.work;
          skipped.push({ ...id, reason: "BUDGET", next: work ? nextPhoto(work) : "photo" });
        } else if (typeof state === "string") skipped.push({ ...id, reason: state });
        else if ("row" in state) {
          const work = jobs.get(kind)?.get(ref)?.work;
          skipped.push({ ...id, reason: "PENDING", ...(state.module.photos ? {
            next: work ? nextPhoto(work) : "photo" as const } : {}) });
        } else if (state.result) {
          performed.push({ ...id, result: state.result, ...(state.finding ? { finding: { ...state.finding } } : {}) });
        } else {
          const code = state.finding?.code;
          skipped.push({ ...id, ...(state.finding?.review && {review:state.finding.review}), ...(state.finding?.missing ? { missing: state.finding.missing } : {}),
            reason: code === "HOLD" || code === "ERROR" ? code : state.failed ? "UNKNOWN" : "RUNNING" });
        }
      }
    }
    const has = (reason: Reason) => skipped.some(item => item.reason === reason);
    const state = has("PENDING") ? "REPLAN" : has("RUNNING") ? "WAIT" : has("BUDGET") ? "CONTINUE" :
      skipped.length || performed.some(item => item.finding?.recheck) ? "HOLD" : "CHECKED";
    return { state, performed, skipped };
  }

  async function prepare(kind: Kind, photos: Uint8Array[], progress?: Progress) {
    const permission = permissions.get(kind);
    const clear = () => { for (const photo of photos) photo.fill(0); };
    let cancel: (() => void) | undefined;
    let ready = false;
    try {
      if (kind === "FACE_PAST") refreshFace();
      const module = device.installed(kind);
      if (!permission || permission !== permissions.get(kind) || permission.preparing || permission.registered ||
          !module || module !== permission.owner || module.current({ ...permission.scope })) return false;
      const { signal } = permission.lifetime;
      permission.preparing = true;
      // A stalled worker must not keep the UI waiting for cancellation.
      const stopped = new Promise<false>(resolve => {
        cancel = () => { clear(); resolve(false); };
        signal.addEventListener("abort", cancel, { once: true });
      });
      const scope = { ...permission.scope };
      const content = contentKey(photos);
      const work = kind === "COPY" ? module.prepareCopy?.(scope, photos[0], progress)
        : photos.length >= 2 && module.prepareFaces?.(scope, photos, progress);
      const prepared = await Promise.race([Promise.all([work, content]), stopped]);
      if (kind === "FACE_PAST") refreshFace();
      if (!prepared || prepared[0] !== true || signal.aborted || device.installed(kind) !== module) return false;
      const receipt = module.current({ ...permission.scope });
      if (!receipt || !usable(permission.scope, receipt, Date.now()) || signal.aborted) return false;
      permission.registered = identity(receipt);
      permission.content = prepared[1];
      permission.progress = progress;
      setDeadline(permission, receipt.expiresAt);
      ready = true;
      return true;
    } catch { return false; }
    finally {
      if (permission && cancel) {
        permission.lifetime.signal.removeEventListener("abort", cancel);
        permission.preparing = false;
        if (!ready && permissions.get(kind) === permission) unavailable(kind, "MATERIAL");
      }
      clear();
    }
  }

  // A current match can prompt a question. It never supplies a statement.
  function matched(ref: string, only?: Kind) {
    const row = current(ref);
    if (!row) return false;
    for (const kind of requested) {
      if (only && kind !== only) continue;
      const job = jobs.get(kind)?.get(ref);
      if (job?.result !== "MATCH") continue;
      const ready = inspect(kind, row.key[1], row);
      if (typeof ready !== "string" && ready.stamp === job.stamp && !job.controller.signal.aborted) return true;
    }
    return false;
  }

  function sameContent(ref: string) {
    const job = jobs.get("COPY")!.get(ref);
    const row = current(ref);
    if (!row || !job?.same) return;
    const ready = inspect("COPY", row.key[1], row);
    if (typeof ready === "string" || job.stamp !== ready.stamp) {
      drop(ref, "COPY");
      return;
    }
    const { scope, reference, revision } = ready.receipt;
    return { material: scope.material, reference: reference.ref, materialRevision: revision, basis: "SAME_CONTENT" as const };
  }

  function forget(ref: string) {
    for (const kind of requested) drop(ref, kind);
  }

  function discardPausedPhotos(site:string) {
    for (const group of jobs.values()) for (const job of group.values())
      if (job.paused && job.site===site && job.work) discardWork(job.work);
  }

  function close() {
    unsubscribe();
    for (const kind of requested) withdraw(kind);
    requested.clear();
  }

  // Skipping an unregistered input changes the search scope. Withdrawing
  // an active permission keeps the record that its requested work was held.
  function skip(kind: Kind) {
    if (!requested.has(kind)) return;
    withdraw(kind);
    requested.delete(kind);
  }

  return { request, skip, refreshFace, forget, discardPausedPhotos, run, progress, withdraw, close, sameContent, matched, checkBasis,
    faceReady: (site: string) => !!permissions.get("FACE_PAST")?.registered &&
      typeof inspect("FACE_PAST", site) !== "string",
    prepareCopy: (bytes: Uint8Array, progress?: Progress) => prepare("COPY", [bytes], progress),
    prepareFaces: (photos: Uint8Array[], progress?: Progress) => prepare("FACE_PAST", photos, progress) };
}
