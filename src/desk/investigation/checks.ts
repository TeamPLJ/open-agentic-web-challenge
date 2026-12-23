import { checkBudget, type BudgetInput, type Usage } from "../../runtime/engine/check-budget.ts";
import type { Row } from "../candidates/dedup-candidate.ts";
import { isExactText } from "../eligibility/check-eligibility.ts";
import { issueGrant, type Grant } from "../grants/issue-grant.ts";
import { discardGrant } from "../grants/discard-grant.ts";
import { withdrawGrant } from "../revoke/withdraw-grant.ts";
import { planNextAction } from "../planner/plan-next-action.ts";
import {
  Device, usable, verdict, type Choice, type DeviceModule, type Kind, type LocalScope, type Receipt,
} from "./device.ts";

export type Budget = Omit<BudgetInput, "remoteStep"> & { extendable?: (keyof Usage)[] };
type Permission = { scope: LocalScope; sites: string[]; face?: Grant; owner?: DeviceModule };
type Done = "MATCH" | "NO_MATCH" | "NO_FACE";
type Reason = "NOT_READY" | "NO_CONSENT" | "MATERIAL" | "CHANGED" | "UNKNOWN" | "BUDGET" | "LIMIT" | "RUNNING" | "PENDING";
type Job = {
  stamp: string; controller: AbortController; finished: Promise<Done | undefined>;
  result?: Done; failed?: boolean;
};
type Identity = { candidateRef: string; version: number; kind: Kind };
type Ready = { receipt: Receipt; module: DeviceModule; stamp: string; permission: Permission };

export function retire(grant: Grant) {
  if ("active" in withdrawGrant({ withdraw: true, grant: grant.grant, current: grant.grant })) {
    const cleared = discardGrant({ issued: grant, derived: [], answers: [], approvals: [], revoked: [] });
    Object.assign(grant, cleared.issued);
  }
}

/** One instance per intake. A candidate id is issued once, by this tab. */
export function localChecks(caseId: string, current: (ref: string) => Row | undefined,
  invalidate: (candidate: string, kind: Kind) => void) {
  const device = new Device();
  const requested = new Set<Kind>();
  const waiting = new Map<Kind, "MATERIAL" | "NOT_READY">();
  const permissions = new Map<Kind, Permission>();
  const jobs = new Map<Kind, Map<string, Job>>([["COPY", new Map()], ["FACE_PAST", new Map()]]);
  const expiry = new Map<Kind, ReturnType<typeof setTimeout>>();

  function drop(ref: string, kind: Kind) {
    const group = jobs.get(kind)!;
    const job = group.get(ref);
    if (!job) return;
    group.delete(ref);
    job.controller.abort();
    invalidate(ref, kind);
  }

  function withdraw(kind: Kind) {
    waiting.delete(kind);
    const old = permissions.get(kind);
    permissions.delete(kind);
    clearTimeout(expiry.get(kind));
    expiry.delete(kind);
    for (const ref of jobs.get(kind)!.keys()) drop(ref, kind);
    if (!old) return;
    if (old.face) retire(old.face);
    // Deny any further use before asking the core to stop outstanding work.
    try { (old.owner ?? device.installed(kind))?.destroy({ ...old.scope }); } catch { /* remain revoked */ }
  }

  function request(kind: Kind, choice: Choice, sites: string[]) {
    if (kind !== "COPY" && kind !== "FACE_PAST") return;
    withdraw(kind);
    requested.add(kind);
    if (choice?.consented !== true || (kind === "COPY" ? choice.source !== "COPY" :
      choice.source !== "SELF" || choice.direct !== true)) return;
    if (!isExactText(choice.material)) {
      // The user can choose the check before a module exists. A choice by itself is not a grant.
      waiting.set(kind, device.installed(kind) ? "MATERIAL" : "NOT_READY");
      return;
    }
    if (!sites.length) return;
    const scope = { caseId, grant: crypto.randomUUID(), material: choice.material, kind };
    if (kind === "COPY") {
      // A tab-only copyScope. No fingerprint submission or face grant is issued here.
      permissions.set(kind, { scope, sites });
    } else {
      const face = issueGrant({ caseId, sites, grant: scope.grant, purposes: ["FACE_PAST"], consents: { pastFace: true } });
      if (face.active) permissions.set(kind, { scope, sites, face });
    }
  }

  function removeSite(site: string) {
    for (const [kind, permission] of permissions) {
      permission.sites = permission.sites.filter(value => value !== site);
      if (!permission.sites.length) withdraw(kind);
    }
  }

  function inspect(kind: Kind, row: Row): Ready | Reason {
    const missing = waiting.get(kind);
    if (missing) return missing;
    const permission = permissions.get(kind);
    if (!permission?.sites.includes(row.key[1]) || (kind === "FACE_PAST" && !permission.face?.active)) return "NO_CONSENT";
    const { scope } = permission;
    try {
      const module = device.installed(kind);
      if (permission.owner && module !== permission.owner) {
        withdraw(kind);
        return "NOT_READY";
      }
      if (!module) return "NOT_READY";
      permission.owner = module;
      const receipt = structuredClone(module.current({ ...scope }));
      if (!receipt) return "MATERIAL";
      const now = Date.now();
      if (receipt.expiresAt <= now) {
        withdraw(kind);
        return "MATERIAL";
      }
      if (!usable(scope, receipt, now)) return "NOT_READY";
      // A changing TTL cannot prolong this consent. Re-read the live status again on completion.
      if (!expiry.has(kind)) {
        const timer = setTimeout(() => withdraw(kind), Math.min(2_147_483_647, receipt.expiresAt - now));
        (timer as unknown as { unref?: () => void }).unref?.();
        expiry.set(kind, timer);
      }
      const stamp = JSON.stringify([row.key, row.version, scope.grant, scope.material, receipt.revision,
        receipt.reference.ref, receipt.evaluation.modelVersion, receipt.expiresAt, receipt.requiresSSCD,
        receipt.reference.case_id ?? receipt.reference.toolResults?.created.case_id]);
      return { module, receipt, stamp, permission };
    } catch { return "UNKNOWN"; }
  }

  function stage(ref: string, kind: Kind, budget: Budget): Reason | Job | (Ready & { row: Row }) {
    const row = current(ref);
    if (!row || !requested.has(kind)) return "CHANGED";
    const ready = inspect(kind, row);
    const job = jobs.get(kind)!.get(ref);
    if (job && (typeof ready === "string" || job.stamp !== ready.stamp)) drop(ref, kind);
    else if (job) return job;
    if (typeof ready === "string") return ready;
    const allowance = checkBudget({ ...budget, remoteStep: false });
    if (budget.restored !== false) return "LIMIT";
    if (!("allowed" in allowance)) {
      return allowance.state === "OVER_BUDGET" && allowance.limit && budget.extendable?.includes(allowance.limit)
        ? "BUDGET" : "LIMIT";
    }
    if (kind === "FACE_PAST") {
      const face = ready.permission.face!;
      const plan = planNextAction({ caseId, site: row.key[1], available: [row.key[1]], sites: face.sites,
        active: face.active, purposes: face.purposes, clue: "PAST", ready: true, candidateRef: ref,
        candidates: [row], remaining: allowance.remaining, localBudget: budget });
      if (!("action" in plan) || plan.action !== "match_past") return "NO_CONSENT";
    }
    return { ...ready, row };
  }

  function run(ref: string, kind: Kind, budget: Budget): Promise<Done | undefined> {
    const state = stage(ref, kind, budget);
    if (typeof state === "string") return Promise.resolve(undefined);
    if ("finished" in state) return state.finished;
    const { row, receipt, module, stamp } = state;
    const group = jobs.get(kind)!;
    const controller = new AbortController();
    const { signal } = controller;
    let resolve!: (result: Done | undefined) => void;
    const promise = new Promise<Done | undefined>(done => { resolve = done; });
    const job: Job = { controller, stamp, finished: promise };
    group.set(ref, job);
    signal.addEventListener("abort", () => resolve(undefined), { once: true });
    // Reserve before starting the job. Late completion may never replace a newer job.
    void (async () => {
      try {
        const result = await module.compare(structuredClone(row), structuredClone(receipt), signal);
        const latest = current(ref);
        const actual = latest && inspect(kind, latest);
        if (signal.aborted || group.get(ref) !== job) return;
        if (!actual || typeof actual === "string" || actual.stamp !== stamp) return drop(ref, kind);
        job.result = verdict(receipt, result);
      } catch { /* an unknown error is held, not retried on every proposal */ }
      finally {
        job.failed = !job.result;
        resolve(job.result);
      }
    })();
    return promise;
  }

  function progress(rows: Row[], budget: Budget) {
    const performed: (Identity & { result: Done })[] = [];
    const skipped: (Identity & { reason: Reason })[] = [];
    for (const { candidate: ref, version } of rows) {
      for (const kind of requested) {
        const id = { candidateRef: ref, version, kind };
        const state = stage(ref, kind, budget);
        if (typeof state === "string") skipped.push({ ...id, reason: state });
        else if ("row" in state) skipped.push({ ...id, reason: "PENDING" });
        else if (state.result) performed.push({ ...id, result: state.result });
        else skipped.push({ ...id, reason: state.failed ? "UNKNOWN" : "RUNNING" });
      }
    }
    const has = (reason: Reason) => skipped.some(item => item.reason === reason);
    const state = has("PENDING") ? "REPLAN" : has("RUNNING") ? "WAIT" : has("BUDGET") ? "CONTINUE" :
      skipped.length ? "HOLD" : "CHECKED";
    return { state, performed, skipped };
  }

  function forget(ref: string) {
    for (const kind of requested) drop(ref, kind);
  }

  function close() {
    for (const kind of requested) withdraw(kind);
    requested.clear();
  }

  return { request, removeSite, forget, run, progress, withdraw, close };
}
