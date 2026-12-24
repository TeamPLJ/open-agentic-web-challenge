import { exact, positive, validSite, type Site } from "../../platform/common.ts";
import { isExactText, isPlainRecord } from "../eligibility/check-eligibility.ts";
import type { Grant } from "../grants/issue-grant.ts";
import type { Material } from "./send-write.ts";

export type Purpose = "HASH" | "PROTECT";
export type Row = { ref: string; reason: string; version: number; expiresAt: string };
export type Context = {
  site: Site; account: string; purpose: Purpose; session: string; tag: string; rows: Row[];
};
export type Scope = {
  caseId: string; site: Site; purpose: Purpose; reason: string; grant: Grant & { expiresAt?: string };
  answerVersion: number; context: Context;
};

type Model = { module: "HASH" | "FACE"; ready: boolean; modelVersion: string };
type FaceRecord = { record_id: string; faces: number; accepted: boolean; original_destroyed: boolean };

/** Trusted device metadata only. Capture binding before starting K01/K02. Refresh
 * consent, loader, evaluation and the live device result on every read. */
export type Proof = {
  binding: {
    caseId: string; site: Site; account: string; session: string; grant: string;
    answerVersion: number; tag: string; row: Row;
  };
  result: { ref: string; purpose: Purpose; released: boolean };
  allowed: boolean; consented: boolean; revision: number; expiresAt: string;
  modelVersion: string; loader: Model; evaluation: Model & { copyValidation?: boolean };
} & (
  | { source: "COPY" }
  | { source: "SELF"; screenConsent: boolean; records: FaceRecord[]; template: { from_records: number; recordIds: string[] } }
);

// Reject date-only strings, local times and calendar overflow normalized by Date.parse.
function time(value: string): number {
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{1,3})?Z$/.test(value)) return NaN;
  const ms = Date.parse(value);
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 19) === value.slice(0, 19) ? ms : NaN;
}

function supported(site: Site, purpose: Purpose, { ref, reason }: Row) {
  if (typeof ref !== "string") return false;
  // The site owns the alias-to-reason mapping, including replacements.
  if (purpose === "HASH") return site === "SOCIAL" && /^H[1-9][0-9]{0,5}$/.test(ref) &&
    (reason === "NCII" || reason === "SYNTHETIC");
  return purpose === "PROTECT" && /^T[1-9][0-9]{0,5}$/.test(ref) &&
    (reason === "SYNTHETIC" || (site === "SOCIAL" && reason === "IMPERSONATION"));
}

function currentRow(scope: Scope, now: number): Row | undefined {
  const { caseId, site, purpose, reason, grant, answerVersion, context } = scope;
  if (!isExactText(caseId) || !validSite(site) || !positive(answerVersion) ||
      !isPlainRecord(context) || context.site !== site || context.purpose !== purpose ||
      context.account !== "U1" || !isExactText(context.session) || !isExactText(context.tag) ||
      context.tag === "*" || !Array.isArray(context.rows)) return;
  if (!isPlainRecord(grant) || grant.active !== true || grant.caseId !== caseId || !isExactText(grant.grant) ||
      grant.account !== context.account || grant.session !== context.session ||
      !Array.isArray(grant.sites) || !Array.from(grant.sites).every(validSite) || !grant.sites.includes(site) ||
      !Array.isArray(grant.purposes) || grant.purposes.length !== 1 || grant.purposes[0] !== purpose ||
      !Array.isArray(grant.requestIds) || grant.requestIds.length || grant.sessionScope !== undefined ||
      (grant.expiresAt !== undefined && !(time(grant.expiresAt) > now))) return;

  let selected: Row | undefined;
  const refs = new Set<string>();
  for (const row of context.rows) {
    if (!exact(row, ["ref", "reason", "version", "expiresAt"]) || !supported(site, purpose, row) ||
        !positive(row.version) || refs.has(row.ref)) return;
    refs.add(row.ref);
    if (row.reason !== reason) continue;
    if (selected || !(time(row.expiresAt) > now)) return;
    selected = { ...row };
  }
  return selected;
}

export function selectRow(scope: Scope): Row | undefined {
  return currentRow(scope, Date.now());
}

function faceSources(proof: Extract<Proof, { source: "SELF" }>): string[] | undefined {
  const { records, template } = proof;
  if (proof.screenConsent !== true || !Array.isArray(records) || records.length < 2 ||
      template?.from_records !== records.length || !Array.isArray(template.recordIds) ||
      template.recordIds.length !== records.length) return;
  const ids = new Set<string>();
  for (const record of records) {
    if (record?.accepted !== true || record.original_destroyed !== true || record.faces !== 1 ||
        !isExactText(record.record_id) || ids.has(record.record_id)) return;
    ids.add(record.record_id);
  }
  for (const id of template.recordIds) if (!ids.delete(id)) return;
  return [...template.recordIds].sort();
}

function check(scope: Scope, proof: Proof, now: number) {
  const row = currentRow(scope, now);
  if (!row || !isPlainRecord(proof) || "state" in proof) return;
  const { caseId, site, purpose, reason, grant, answerVersion, context: { account, session, tag } } = scope;
  const { binding, result, evaluation, loader, modelVersion, revision } = proof;
  if (binding?.caseId !== caseId || binding.site !== site || binding.account !== account ||
      binding.session !== session || binding.grant !== grant.grant || binding.answerVersion !== answerVersion ||
      binding.tag !== tag || binding.row?.ref !== row.ref || binding.row.reason !== reason ||
      binding.row.version !== row.version || binding.row.expiresAt !== row.expiresAt ||
      !exact(result, ["ref", "purpose", "released"]) || "state" in result || result.released !== true ||
      result.ref !== row.ref || result.purpose !== purpose || !positive(revision) ||
      proof.allowed !== true || proof.consented !== true || !(time(proof.expiresAt) > now)) return;

  const module = purpose === "HASH" ? "HASH" : "FACE";
  if (!isExactText(modelVersion) || loader?.ready !== true || loader.module !== module ||
      loader.modelVersion !== modelVersion || evaluation?.ready !== true ||
      evaluation.module !== module || evaluation.modelVersion !== modelVersion) return;
  let sources: string[] | undefined;
  if (purpose === "HASH") {
    if (proof.source !== "COPY" || evaluation.copyValidation !== true) return;
  } else {
    if (proof.source !== "SELF") return;
    sources = faceSources(proof);
    if (!sources) return;
  }

  const expiresAt = grant.expiresAt !== undefined && time(grant.expiresAt) < time(row.expiresAt)
    ? grant.expiresAt : row.expiresAt;
  const material = { ref: row.ref, caseId, account, site, purpose, reason, expiresAt };
  // Compare only checked metadata. Never retain a caller's mutable context or proof.
  const key = JSON.stringify([material, row.version, row.expiresAt, tag, session, grant.grant, grant.sites,
    grant.expiresAt, answerVersion, modelVersion, revision, proof.expiresAt, sources]);
  return { material, key };
}

/** One book per tab. A failed recheck retires only this purpose, even if old answers return. */
export function materialBook() {
  const slots = new Map<Purpose, { material: Material; key: string }>();
  const generations = { HASH: 0, PROTECT: 0 };
  return {
    issue(scope: Scope, proof: Proof): Material | undefined {
      const { purpose } = scope;
      slots.delete(purpose);
      const checked = check(scope, proof, Date.now());
      if (!checked) return;
      const version = ++generations[purpose];
      if (!positive(version)) return;
      const material = { ...checked.material, version };
      slots.set(purpose, { material, key: checked.key });
      return { ...material };
    },
    read(scope: Scope, proof: Proof): { material: Material; checkedAt: string } | undefined {
      const slot = slots.get(scope.purpose);
      if (!slot) return;
      const now = Date.now();
      if (check(scope, proof, now)?.key !== slot.key) {
        slots.delete(scope.purpose);
        return;
      }
      return { material: { ...slot.material }, checkedAt: new Date(now).toISOString() };
    },
    clear(): void {
      slots.clear();
    },
  };
}
