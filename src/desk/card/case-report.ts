import { positive, serviceAt, validRegistration, validSite, type Site } from "../../platform/common.ts";
import { requestNumber } from "../../platform/draft/index.ts";
import { isHarmType } from "../eligibility/check-eligibility.ts";
import type { Attempt } from "../write/send-write.ts";
import { finalPurpose, isOneOf, isTarget, readEntries, samePair, type Entry } from "./entry.ts";
import { PURPOSES, type ReportOutput } from "./report.ts";
import { updateCard } from "./update-card.ts";

type Item = ReportOutput["report"]["items"][number];
type Owner = { account: string; space: number };
type Observed = { site: Site; account: string; space: number; caseId: string };
type Sent = { attempt: Attempt; space?: number };
type Purpose = typeof PURPOSES[number];
type Phase = "AWAITING_CLOSE" | "RECEIVING";
type Detail = { site: Site; requestId: string; purpose: Purpose; progress?: Phase; expiresAt?: number;
  check?: "FAILED" | "RECHECK"; target?: string };
type Row = { detail: Detail; entry: Entry };
type Protection = { site: Site; registration: string; requestId: string; receiptId: string } &
  ({ version: number; state: "ACTIVE" | "INACTIVE" | "PENDING" } | { version?: number; state: "CANCELLED" });
export type CaseDetails = {
  rows: Detail[];
  protections: Protection[];
  reasons: { target: string; reasons: string[] }[];
};
export type Snapshot = ReportOutput & { details: CaseDetails };
type Finding = Item & { site: Site; reasons?: string[]; draft?: unknown };
type Result = { entry: Entry; progress?: Phase; expiresAt?: number };
const key = (site: string, id: string) => JSON.stringify([site, id]);

/** One tab and case. Only the owning flows supply attempts and already verified
 * deliveries. Never retain bodies, answers, sessions, model output or photos. */
export function caseReport(caseId: string, owner: (site: Site) => Owner | undefined) {
  const owners = new Map<Site, Owner>();
  const rows = new Map<string, Row>();
  const protections = new Map<string, Protection>();
  const items = new Map<string, { site: Site; item: Item; reasons: Set<string> }>();
  let ended = false;
  let invalid = false;

  function bind(site: Site) {
    const login = owner(site);
    if (ended || !validSite(site) || !login?.account || !positive(login.space)) return false;
    const pinned = owners.get(site);
    if (!pinned) owners.set(site, { account: login.account, space: login.space });
    return !pinned || (login.account === pinned.account && login.space === pinned.space);
  }
  function matches(row: Observed) {
    const pinned = owners.get(row.site);
    return row.caseId === caseId && !!pinned && pinned.account === row.account &&
      pinned.space === row.space && bind(row.site);
  }
  function fail() { invalid = true; return false; }

  // Replace the draft book's snapshot, never accumulate the same post across renders.
  function review(list: Finding[]) {
    if (ended) return;
    const visible = new Set([...owners.keys()].filter(bind));
    items.clear();
    for (const { site, target, outcome, reasonCode, reasons: evidence, draft } of list) {
      if (!owners.has(site) || !isTarget(target) || !serviceAt(site, target.split("/")[0])) return fail();
      if (!visible.has(site)) continue;
      const item: Item = outcome === "READY" && !draft
        ? { target, outcome: "HELD", reasonCode: "DRAFT_NOT_READY" } : { target, outcome, reasonCode };
      // The book supplies a representative first. Never upgrade a held item from a secondary reason.
      const finding = items.get(target) ?? { site, item, reasons: new Set<string>() };
      for (const reason of evidence ?? []) if (isHarmType(reason)) finding.reasons.add(reason);
      items.set(target, finding);
    }
  }

  // Called with the ledger row created by the successful R09 reserve, not a preview or a number.
  function observe({ attempt, space }: Sent, result?: Result, check?: Detail["check"]) {
    if (ended) return false;
    const { site, requestId, purpose, target } = attempt;
    if (!validSite(site) || !positive(space) || !matches({ ...attempt, site, space })) return false;
    if (!requestNumber(requestId) || !isOneOf(PURPOSES, purpose) ||
        (purpose === "REPORT" && (!isTarget(target) || !serviceAt(site, target.split("/")[0]))) ||
        (purpose === "CANCEL" && !validRegistration(target))) return fail();
    const id = key(site, requestId);
    const old = rows.get(id);
    const displayTarget = purpose === "REPORT" || purpose === "CANCEL" ? target : undefined;
    if (old && (old.detail.purpose !== purpose || old.detail.target !== displayTarget)) return fail();
    const row: Row = old ?? { detail: { site, requestId, purpose, target: displayTarget },
      entry: { site, requestId, code: "UNKNOWN_OUTCOME", revision: 0 } };
    rows.set(id, row);
    if (!result) return true;
    const next = readEntries([result.entry])?.[0];
    if (!next || !samePair(next, attempt) || (next.receiptId && !requestNumber(next.receiptId)) ||
        (finalPurpose(next.rejectCode) && finalPurpose(next.rejectCode) !== purpose)) return fail();
    const prev = row.entry;
    const conflict = () => { row.detail.check = "RECHECK"; return false; };
    if (prev.receiptId && next.receiptId && prev.receiptId !== next.receiptId) return conflict();
    if (prev.code !== "UNKNOWN_OUTCOME") {
      if (next.code === "UNKNOWN_OUTCOME") return false;
      if (next.revision < prev.revision) return finalPurpose(next.rejectCode) ? conflict() : false;
      if (next.revision === prev.revision) {
        if (JSON.stringify(prev) !== JSON.stringify(next)) return conflict();
      } else if (["REJECTED", "RESOLVED", "DECLINED", "NO_ACTION"].includes(prev.code)) return conflict();
    }
    const { progress, expiresAt } = result;
    if (progress && (next.code !== "UNKNOWN_OUTCOME" ||
        (progress === "RECEIVING" ? purpose !== "REPORT" :
          progress !== "AWAITING_CLOSE" || !positive(expiresAt) || !["REPORT", "CANCEL"].includes(purpose)))) return fail();
    if (next.code === "UNKNOWN_OUTCOME" && row.detail.progress) {
      if (!progress) { if (check) row.detail.check = check; return false; }
      if (progress === "AWAITING_CLOSE" && (row.detail.progress === "RECEIVING" ||
          row.detail.expiresAt !== expiresAt)) return conflict();
    }
    row.entry = next;
    row.detail = { site, requestId, purpose, target: displayTarget, check, progress, expiresAt };
    return true;
  }

  function markFailed({ attempt, space }: Sent) {
    const { site, requestId, purpose } = attempt;
    if (!validSite(site) || !positive(space) || !matches({ ...attempt, site, space })) return;
    const row = rows.get(key(site, requestId));
    if (row?.detail.purpose === purpose) row.detail.check = "FAILED";
  }

  // Only a verified live QP or a confirmed QC can supply current effectiveness.
  function protection(scope: Observed, value: Protection) {
    if (!matches(scope) || scope.site !== value.site || !validRegistration(value.registration) ||
        !requestNumber(value.requestId) || !requestNumber(value.receiptId) || (value.state !== "CANCELLED" && !positive(value.version))) return;
    const id = key(value.site, value.registration);
    const prev = protections.get(id);
    if (prev && (prev.requestId !== value.requestId || prev.receiptId !== value.receiptId ||
        prev.state === "CANCELLED" || (value.state !== "CANCELLED" && prev.version > value.version))) return;
    const { site, registration, requestId, receiptId, state } = value;
    const identity = { site, registration, requestId, receiptId };
    protections.set(id, state === "CANCELLED" ? { ...identity, state } : { ...identity, version: value.version, state });
  }

  function build(visible: ReadonlySet<Site>): Snapshot | { state: "INVALID" } {
    if (invalid) return { state: "INVALID" };
    const all = [...rows.values()].filter(row => visible.has(row.detail.site));
    const findings = [...items.values()].filter(row => visible.has(row.site));
    const output = updateCard({ caseId, investigation: findings.map(row => row.item),
      attempts: all.map(row => row.detail), entries: all.map(row => row.entry) });
    if (!("report" in output)) return { state: "INVALID" };
    return { ...output, details: structuredClone({ rows: all.map(row => row.detail),
      protections: [...protections.values()].filter(row => visible.has(row.site)),
      reasons: findings.map(({ item, reasons }) => ({ target: item.target, reasons: [...reasons] })) }) };
  }
  function snapshot(): Snapshot | { state: "INVALID" | "HIDDEN" } {
    if (ended || ![...owners.keys()].every(bind)) return { state: "HIDDEN" };
    return build(new Set(owners.keys()));
  }
  // Only the live panel can use a subset. Recompute totals before rendering,
  // without forgetting the disconnected site's original account or space.
  function screenSnapshot(): (Snapshot & { partial: boolean }) | { state: "INVALID" | "HIDDEN" } {
    const visible = new Set([...owners.keys()].filter(bind));
    if (ended || (owners.size && !visible.size)) return { state: "HIDDEN" };
    const result = build(visible);
    return "state" in result ? result : { ...result, partial: visible.size !== owners.size };
  }
  return { bind, matches, review, observe, markFailed, protection, snapshot, screenSnapshot, end() {
    ended = true;
    owners.clear(); rows.clear(); protections.clear(); items.clear();
  } };
}
