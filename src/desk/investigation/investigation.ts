import { attestTarget } from "../../change-description.ts";
import { standalone } from "../../site-config.ts";
import type { DeskNetwork } from "../executor/desk-network.ts";
import { checkBudget } from "../../runtime/engine/check-budget.ts";
import { nextAction } from "../../runtime/engine/next-action.ts";
import { ALLOWED } from "../address/check-address.ts";
import { dedupCandidate, isPostId, isSiteService, isVersion, sameKey, type DedupResult, type Row } from "../candidates/dedup-candidate.ts";
import { isExactText, isHarmType, isPlainRecord } from "../eligibility/check-eligibility.ts";
import { accountFacts, checkEvidence, maskedBio } from "../evidence/check-evidence.ts";
import type { ReceivePhoto } from "./photographs.ts";
import { selectDraftTarget } from "../selection/select-draft-target.ts";
import { issueGrant, type Grant } from "../grants/issue-grant.ts";
import { planNextAction, planPage, type Plan } from "../planner/plan-next-action.ts";
import { validPage, type PageRequest } from "../../platform/public-page.ts";
import type { BudgetInput } from "../../runtime/engine/check-budget.ts";
import { expireAt, localChecks, retire, type Budget } from "./checks.ts";
import type { Choice, Device, Kind } from "./device.ts";
import { bindIntake, invalid, type Clue, type Intake, type Site } from "./intake.ts";
import { publicResponse } from "./public-response.ts";

export type Context = {
  caseId: string; person: string; tab: string; space: number;
  account: string; session: string; site: string; origin: string; expires: number;
};
export type PublicPost = {
  site: string; service: string; postId: string; version: number; public: boolean; code: string;
  alias?: string; bio?: string; caption?: string; tag?: string; duration?: number; displayName?: string; relation?: string; conflict?: boolean;
};
export type ConfirmedFacts = { privacyPost?: { ref:string; version:number }; operator?: { ref: string; version: number }; private?: boolean; denied?: boolean; change?: string; confirmedChange?: string; forPost?: { ref: string; version: number } };
export type Consent = { lookup: boolean; scope: "TARGETS" | "LIST"; explore?: boolean };
export type ListRestart = Readonly<{ site: Site }>;
export type ListCoverage = {
  site: Site; known: number; checked: number; held: number; unchecked: number;
  missing: number; moreUnknown: boolean; cursorRejected: boolean;
};
type Outcome = "EMPTY" | "DENIED" | "UNSUPPORTED" | "LOOKUP_FAILED" | "UNKNOWN" | "CHANGED";
type Gap = "WITHDRAWN" | "SESSION_LOST" | "LIST_PENDING" | "LIST_REJECTED" | "LIST_ONLY" | "NO_SESSION";
type Lookup = { locations?: Set<string>; reason?: Outcome; order: number };
type Facts = { relation?: { order: number; value: string }; conflict?: { order: number; value: boolean } };
type History = { version?: number; hidden?: boolean; missingAt?: number; facts?: Facts };
type Authority = {
  occupied?: (target: string) => boolean;
  listing?: {
    cursor: string | null; seen: Set<string>; limit?: number; done: boolean; empty?: boolean;
    known: Set<string>; restart?: ListRestart; reuse?: AbortSignal;
    failed?: "UNKNOWN" | "DENIED" | "UNSUPPORTED" | "LOOKUP_FAILED" | "LIST_REJECTED";
    active?: { request: PageRequest; order: number; ref: string };
  };
  grant: Grant; context: Context; scope: Consent["scope"]; clues: Map<string, Clue>;
  history: Map<string, History>; outcomes: Map<string, Lookup>;
  lifetime: AbortController;
  work: AbortController;
  cancel: () => void;
};
export type PublicPlan = Extract<Plan, { purpose: string }>;
type Ticket = { generation: string; clueRef: string; order: number; candidate?: Row };
type Verified = Ticket & { authority: Authority };
type BatchItem = { previous?: Lookup; result: DedupResult; before: Row[] };
type Candidate = {
  row: Row; post: PublicPost; evidenceVersion?: number; authority: Authority; order: number; listedOnly: boolean;
  suspendedAt?: number; reused?: AbortSignal;
  confirmedBy: Set<string>; disposals: Set<() => void>;
};

const hold = { state: "HOLD" } as const;

function validContext(value: Context | undefined, site: Site, intake: Intake): value is Context {
  return !!value && value.caseId === intake.eligible.caseId && value.person === intake.person &&
    [value.account, value.session, value.tab].every(isExactText) && isVersion(value.space) &&
    value.site === site && ALLOWED.some(item => item.site === site && item.origin === value.origin) &&
    Number.isSafeInteger(value.expires) && Date.now() < value.expires;
}

function sameContext(a: Context, b: Context) {
  return a.tab === b.tab && a.space === b.space && a.account === b.account && a.session === b.session &&
    a.origin === b.origin && a.expires === b.expires;
}

// D09 permits NCII and SYNTHETIC for both of these explicit relations.
function openRelation(value: unknown) {
  return value === "OTHER" || value === "COMPROMISED";
}

/** The account/public tools cannot resolve the desk's relation and conflict checks.
 * Each explicit check supersedes only its own field for that particular post version. */
function mergeFacts(history: History | undefined, post: PublicPost, order: number, stale = false): Facts {
  const facts: Facts = history?.version === post.version ? { ...history.facts } : {};
  if (post.conflict !== undefined && (!stale || post.conflict !== false) && order > (facts.conflict?.order ?? 0)) {
    facts.conflict = { order, value: post.conflict !== false };
  }
  if (post.relation !== undefined && order > (facts.relation?.order ?? 0)) {
    const relation = post.relation;
    if (!stale || !openRelation(relation)) {
      facts.relation = { order, value: openRelation(relation) || relation === "AUTHORIZED" ? relation : "UNKNOWN" };
    } else if (relation === "COMPROMISED" && facts.relation?.value === "OTHER") {
      // A stale reply may withdraw support for impersonation, but it must
      // never authorize other reasons or override a same-version hold.
      delete facts.relation;
    }
  }
  return facts;
}

/** 'read' and 'receive' are desk/executor interfaces. Only plan, match proposals and a redacted
 * view may cross the Planner boundary. No public tool is called by this module. */
export function startInvestigation(input: unknown, read: (site: Site) => Context | undefined, network?: DeskNetwork, device?: Device) {
  const intake = bindIntake(input);
  if ("state" in intake) return intake;
  if (network ? !network.delegate(network.start, "Planner") : !standalone) return invalid;
  return investigation(intake, read, network, device);
}

function investigation(record: Intake, read: (site: Site) => Context | undefined, network?: DeskNetwork, device?: Device) {
  const caseId = record.eligible.caseId;
  const sources = new Map<Site, Authority>();
  const excludedSites = new Set<Site>();
  // Only the site and reason survive loss of access, never the target, reference or account.
  const gaps = new Map<Site, Gap>();
  const candidates = new Map<string, Candidate>();
  const plans = new WeakMap<PublicPlan, Ticket>();
  const checks = localChecks(caseId, current, invalidate, device);
  const lifetime = new AbortController();
  let order = 0;
  let closed = false;

  function invalidate(ref: string) {
    disposeActions(candidates.get(ref)?.disposals);
  }

  function disposeActions(actions?: Set<() => void>) {
    if (!actions) return;
    for (const revoke of [...actions]) {
      actions.delete(revoke);
      try { revoke(); } catch { /* keep invalidating the rest */ }
    }
  }

  function remove(ref: string) {
    const candidate = candidates.get(ref);
    const actions = candidate?.disposals;
    // A candidate follow-up is specific to the old version, even if D08
    // keeps the opaque reference for the replacement at this location.
    candidate?.authority.outcomes.delete(ref);
    candidates.delete(ref);
    checks.forget(ref);
    disposeActions(actions);
  }

  function discardWork(authority: Authority) {
    authority.work.abort();
    authority.listing = undefined;
    authority.clues.clear();
    authority.history.clear();
    authority.outcomes.clear();
    for (const [ref, candidate] of candidates) if (candidate.authority === authority) remove(ref);
  }

  function exclude(site: Site): boolean {
    if (closed || excludedSites.has(site) || (site!=="SOCIAL" && site!=="VIDEO")) return false;
    const authority = live(site);
    excludedSites.add(site);
    gaps.delete(site);
    if (authority) discardWork(authority);
    return true;
  }

  // Reopen planning only. An old work signal and stale references stay dead.
  function include(site: Site) {
    return !closed && excludedSites.delete(site);
  }

  function withdraw(site: Site, reason: Gap = "WITHDRAWN") {
    const authority = sources.get(site);
    if (!authority) return;
    sources.delete(site);
    if (!closed && !authority.work.signal.aborted && !excludedSites.has(site) && (authority.scope !== "TARGETS" || !covered(site, authority.occupied))) gaps.set(site, reason);
    authority.cancel();
    authority.lifetime.abort();
    retire(authority.grant);
    discardWork(authority);
  }

  function stillCurrent(site: Site, expected: Context) {
    let ctx: Context | undefined;
    try { ctx = read(site); } catch { /* authority lost */ }
    return !closed && validContext(ctx, site, record) && sameContext(ctx, expected);
  }

  function connected(site: Site) {
    const authority = sources.get(site);
    if (!authority || closed) return;
    if (stillCurrent(site, authority.context)) return authority;
    withdraw(site, "SESSION_LOST");
    checks.refreshFace();
  }

  function live(site: Site) {
    const authority = connected(site);
    if (authority && !authority.work.signal.aborted && !excludedSites.has(site)) return authority;
  }

  // An authorized LIST without a location has no clue refs, but still has a scope.
  function publicScope(site: Site) {
    return live(site)?.scope;
  }

  /** Tab-only executor boundary. Callers can inspect copies, never issue a grant by editing them. */
  function access(site: Site) {
    const source = connected(site);
    if (!source) return;
    const { context, grant, clues, scope, lifetime, work } = source;
    return { context: { ...context }, grant: structuredClone(grant), scope, signal: lifetime.signal, workSignal: work.signal,
      clues: [...clues].map(([clueRef, clue]) => ({ clueRef, ...clue })) };
  }

  function current(ref: string, includeSuspended = false) {
    const candidate = candidates.get(ref);
    if (candidate && (includeSuspended || (!candidate.suspendedAt && !reused(candidate))) &&
        candidate.authority === live(candidate.row.key[1] as Site)) return candidate.row;
  }

  function reused(candidate: Candidate) {
    return candidate.listedOnly && candidate.reused && !candidate.reused.aborted;
  }

  function rows(includeSuspended = false) {
    return [...candidates.keys()].flatMap(ref => current(ref, includeSuspended) ?? []);
  }

  function covered(site: Site, occupied?: (target: string) => boolean) {
    const targets = record.clues.filter(clue => clue.site === site);
    return targets.length > 0 && targets.every(clue => clue.clue === "URL" && occupied?.(clue.service + "/" + clue.postId));
  }

  // A final negative status permits a fresh lookup, never a repeat submission.
  function reopenTarget(site: Site, target: string) {
    if (closed || excludedSites.has(site)) return false;
    const clue = record.clues.find(item => item.site === site && item.clue === "URL" && item.service + "/" + item.postId === target);
    if (!clue) return false;
    const authority = live(site);
    if (!authority) {
      if (!gaps.has(site)) gaps.set(site, "WITHDRAWN");
      return false;
    }
    if (!authority.occupied || authority.occupied(target) || [...authority.clues.values()].includes(clue)) return false;
    authority.clues.set(crypto.randomUUID(), clue);
    return true;
  }

  function authorize(site: Site, choice: Consent, occupied?: (target: string) => boolean) {
    if (excludedSites.has(site)) return [];
    checks.refreshFace();
    withdraw(site);
    if (record.eligible.type === null && choice?.scope !== "LIST") return [];
    if (closed || choice?.lookup !== true || (choice.scope !== "TARGETS" && choice.scope !== "LIST") ||
        (choice.scope === "LIST" && choice.explore !== true)) return [];
    const clues = new Map<string, Clue>();
    // A request already in the same case ledger can only be checked by its original
    // number. Never mint a planner reference for its location on reauthorization.
    for (const clue of record.clues) {
      if (clue.site !== site || (clue.clue === "URL" && occupied?.(clue.service + "/" + clue.postId))) continue;
      clues.set(crypto.randomUUID(), clue);
    }
    if (!clues.size && choice.scope !== "LIST" && !covered(site, occupied)) return [];
    let ctx: Context | undefined;
    try { ctx = read(site); } catch { /* no verified session */ }
    if (!validContext(ctx, site, record) || (network && !network.allowedPeers(site, ctx.origin).length)) {
      gaps.set(site, "NO_SESSION");
      return [];
    }
    const grant = issueGrant({ caseId, sites: [site], grant: crypto.randomUUID(), consents: { lookup: true },
      purposes: ["PUBLIC", "ACCOUNT"], account: ctx.account, session: ctx.session });
    if (!grant.active) return [];
    gaps.delete(site);
    const cancel = expireAt(ctx.expires, () => withdraw(site, "SESSION_LOST"));
    sources.set(site, { grant, occupied, context: { ...ctx }, scope: choice.scope, clues, cancel, lifetime: new AbortController(), work: new AbortController(),
      history: new Map(), outcomes: new Map(), listing: choice.scope === "LIST"
        ? { cursor: null, seen: new Set(), known: new Set(), done: false } : undefined });
    return [...clues].map(([clueRef, clue]) => ({ clueRef, site, clue: clue.clue }));
  }

  function nextPage(site: Site, limit: number, budget: BudgetInput) {
    const source = live(site);
    const list = source?.listing;
    if (!source || !list || list.active || list.failed || list.done ||
        (list.limit !== undefined && list.limit !== limit)) return;
    if (record.eligible.type === null && !checks.faceReady(site)) return;
    const request = planPage(site, source.scope, source.grant, source.context.origin + "/" + site, list.cursor, limit, budget,
      network?.allowedPeers(site, source.context.origin));
    if (!request) return;
    list.limit = limit;
    list.active = { request, order: ++order, ref: crypto.randomUUID() };
    return request;
  }

  // Release only an unsent reservation. The cursor and all received pages
  // still belong to the same live grant.
  function releasePage(site: Site, request: PageRequest) {
    const list = live(site)?.listing;
    if (list?.active?.request === request) list.active = undefined;
  }

  // Only a verified refusal of this continuation can offer another scan.
  // The catalog may have changed. Quarantine the old results, including draft
  // approvals, until a fresh public response confirms the location and version.
  function rejectCursor(site: Site, request: PageRequest) {
    const authority = live(site);
    const list = authority?.listing;
    if (!list || request.cursor === null || list.active?.request !== request) return false;
    list.active = undefined;
    list.cursor = null;
    list.failed = "LIST_REJECTED";
    list.restart = Object.freeze({ site });
    const at = ++order;
    for (const candidate of candidates.values()) {
      if (candidate.authority === authority && list.known.has(JSON.stringify(candidate.row.key))) candidate.suspendedAt = at;
    }
    // A disposal callback must not be able to use another unverified result.
    for (const [ref, candidate] of candidates) if (candidate.suspendedAt === at) invalidate(ref);
    return true;
  }

  // This one-use consent covers re-reading the list only. It neither replaces
  // a withdrawn site grant nor issues image, model or spending permission.
  function restartList(item: ListRestart, consent: Consent) {
    const list = item && live(item.site)?.listing;
    if (!list || list.restart !== item || consent?.lookup !== true ||
        consent.scope !== "LIST" || consent.explore !== true) return false;
    list.restart = undefined;
    list.failed = undefined;
    // Even a new scan may not replay a consumed cursor from this grant.
    return true;
  }

  function receivePage(site: Site, request: PageRequest, body: unknown,
    prior?: { skipped: ReadonlyMap<string, unknown>; reuse: AbortSignal }) {
    const authority = live(site);
    const list = authority?.listing;
    const page = list?.active;
    if (!authority || !list || !page || page.request !== request) return;
    list.active = undefined;
    list.failed = "UNKNOWN";
    if (record.eligible.type === null && !checks.faceReady(site)) return "UNKNOWN" as const;
    if (!validPage(body, site, request) || (body.nextCursor && list.seen.has(body.nextCursor))) return "UNKNOWN" as const;
    if (body.nextCursor && list.seen.size >= 128) return;
    // Verify the whole page against the same snapshot before exposing any
    // new candidate. A stale middle item must not publish a partial page.
    const reserved = new Set<string>();
    const posts = body.posts.filter(post => {
      if (!authority.occupied?.(post.service + "/" + post.postId)) return true;
      reserved.add(JSON.stringify([caseId, site, post.service, post.postId]));
      return false;
    });
    const before = rows(true);
    const batch = posts.length ? dedupCandidate({ caseId, active: true, site, code: "MATCH", posts, rows: before,
      issuedList: posts.map(() => crypto.randomUUID()) }) : { results: [] };
    if ("state" in batch || (posts.length && network && !network.delegate("Planner", "Normalizer"))) return;
    for (const item of batch.results) {
      if ("state" in item) return;
      const history = authority.history.get(JSON.stringify(item.key));
      if ((history?.missingAt ?? 0) > page.order || (history?.version !== undefined &&
          (item.version < history.version || (history.hidden && item.version === history.version))) ||
          (candidates.get(item.candidate)?.suspendedAt ?? 0) > page.order) return;
    }
    if (live(site) !== authority) return;
    const result: Row[] = [];
    const checked = { authority, generation: authority.grant.grant, order: page.order, clueRef: page.ref };
    for (const [index, post] of posts.entries()) {
      if (live(site) !== authority) return;
      const location = JSON.stringify([caseId, site, post.service, post.postId]);
      const duplicate = list.known.has(location) && authority.history.get(location)?.version === post.version;
      const row = applyPost(checked, { site, purpose: "LIST" }, { ...post, site, code: "MATCH", public: true },
        { before, result: batch.results[index] });
      if (!row) return;
      list.known.add(location);
      // Keep only this grant's freshly confirmed list entry, never old refs
      // or evidence. A changed selection immediately reopens the location.
      const candidate = candidates.get(row.candidate)!;
      candidate.reused = prior?.skipped.has(post.service + "/" + post.postId) ? prior.reuse : undefined;
      if (reused(candidate)) {
        list.reuse = candidate.reused;
        continue;
      }
      if (!duplicate) result.push(row);
    }
    if (live(site) !== authority) return;
    for (const location of reserved) list.known.delete(location);
    list.cursor = body.nextCursor;
    if (list.cursor) list.seen.add(list.cursor);
    list.done = list.cursor === null;
    if (list.done) {
      // Absence from the new catalog is a gap, never evidence of deletion.
      for (const [ref, candidate] of candidates) {
        if (candidate.authority === authority && candidate.suspendedAt) remove(ref);
      }
    }
    list.failed = undefined;
    list.empty = body.code === "EMPTY";
    return result;
  }

  function holdPage(site: Site, request: PageRequest | undefined, reason: "DENIED" | "UNSUPPORTED" | "LOOKUP_FAILED") {
    const list = live(site)?.listing;
    if (!list || list.done || list.active?.request !== request) return;
    list.active = undefined;
    list.failed = reason;
  }

  function pageState(site: Site) {
    const list = live(site)?.listing;
    return !list ? undefined : list.failed ? "HOLD" : list.done ? "DONE" : list.active ? "ACTIVE" : "PENDING";
  }

  function plan(proposal: unknown, budget: Budget, retry?: "CONFIRMED_FAILURE") {
    if (closed || !isPlainRecord(proposal) ||
        Object.keys(proposal).some(key => !["site", "clue", "type", "clueRef", "candidateRef"].includes(key))) return invalid;
    const { site, type, clueRef, candidateRef } = proposal;
    const follow = Object.hasOwn(proposal, "candidateRef");
    const clue = follow ? "URL" : proposal.clue;
    if (!isHarmType(type) || !record.eligible.types.includes(type) ||
        (site !== "SOCIAL" && site !== "VIDEO") || (clue !== "URL" && clue !== "ACCOUNT")) return invalid;
    const authority = live(site);
    if (!authority) return invalid;
    let id: string;
    let target: Clue | { site: Site; clue: "URL"; candidateRef: string; candidates: Row[] };
    let candidate: Row | undefined;
    if (follow) {
      if (!isExactText(candidateRef) || "clue" in proposal || "clueRef" in proposal) return invalid;
      candidate = current(candidateRef);
      if (!candidate || candidate.key[0] !== caseId || candidate.key[1] !== site) return invalid;
      // A follow-up may also answer an exact user-supplied URL. Keep its
      // D08 binding, but settle that URL once rather than requesting it again.
      id = [...authority.clues].find(([, item]) => item.clue === "URL" &&
        item.service === candidate!.key[2] && item.postId === candidate!.key[3])?.[0] ?? candidateRef;
      target = { site, clue: "URL", candidateRef, candidates: rows() };
    } else {
      if (clueRef === undefined && authority.clues.size !== 1) return invalid;
      const matches = [...authority.clues].filter(([ref, value]) =>
        value.clue === clue && (clueRef === undefined || ref === clueRef));
      if (matches.length !== 1) return invalid;
      [[id, target]] = matches;
    }
    const reason = authority.outcomes.get(id)?.reason;
    if (reason && reason !== "CHANGED" && !(retry === "CONFIRMED_FAILURE" && reason === "LOOKUP_FAILED")) return invalid;
    const allowance = checkBudget({ ...budget, remoteStep: true });
    if (!("allowed" in allowance)) return { ...allowance, calls: 0 as const };
    const { grant, context } = authority;
    const delegate = context.origin + "/" + site;
    const decision = nextAction({ start: "Intake", agent: "Planner", instructions: network?.plannerInstructions ?? "Choose one confirmed clue",
      message: "", ready: true, browser: true, allowed: network?.allowedPeers(site, context.origin) ?? [delegate],
      budgetAllowed: allowance.allowed,
      // R06 includes the proposed last hop. R05 compares it with the already active path.
      publicRefs: candidate ? rows().map(row => row.candidate) : [],
      clueRefs: [...authority.clues.keys()],
      modelAnswer: { delegate, clue, ...(candidate ? { candidateRef: candidate.candidate } : { clueRef: id }) },
      chain: budget.chain.at(-1) === delegate ? budget.chain.slice(0, -1) : budget.chain });
    if (!("delegate" in decision) || decision.delegate !== delegate || decision.clue !== clue) return invalid;
    const result = planNextAction({ ...target, caseId, sites: grant.sites, available: [site], active: grant.active,
      purposes: grant.purposes, remaining: allowance.remaining });
    if (!("purpose" in result) || (result.purpose === "ACCOUNT" ? !result.alias : !result.service || !result.postId)) {
      return invalid;
    }
    Object.freeze(result);
    plans.set(result, { generation: authority.grant.grant, clueRef: id, order: ++order, candidate });
    return result;
  }

  function ticket(plan: PublicPlan) {
    const ticket = plans.get(plan);
    if (!ticket) return;
    const authority = live(plan.site as Site);
    if (authority?.grant.grant === ticket.generation && (ticket.candidate
      ? current(ticket.candidate.candidate) === ticket.candidate : authority.clues.has(ticket.clueRef))) {
      return { ...ticket, authority };
    }
  }

  // A failed refresh cannot certify that a previous public result is still available.
  // EMPTY carries no version. Fence older replies by attempt order, including a different clue
  // for the same URL. This is not a new post version or proof of deletion.
  function loseLocation(checked: Verified, location: string, missing: boolean) {
    const { authority, order } = checked;
    const found = [...candidates.values()].find(item =>
      item.authority === authority && JSON.stringify(item.row.key) === location);
    // A transport or clue failure affects just that lookup. An independent confirmation of
    // this exact version remains usable. Only a missing public address or visibility change
    // can invalidate the location for all clues and fence unrelated in-flight replies.
    if (!missing) {
      if (!found || !found.confirmedBy.delete(checked.clueRef) || found.confirmedBy.size) return;
    }
    const history = authority.history.get(location);
    // After a failed refresh only a same-version restriction can survive. A former
    // positive relation must never authorize another draft on its own.
    const facts = { ...history?.facts };
    if (!found || found.order <= order) {
      if (facts.conflict?.value === false) delete facts.conflict;
      if (openRelation(facts.relation?.value)) delete facts.relation;
    }
    authority.history.set(location, { ...history, facts,
      missingAt: missing ? Math.max(history?.missingAt ?? 0, order) : history?.missingAt,
      hidden: history?.hidden || (missing && (!found || found.order < order)) });
    if (missing && found && found.order > order) return;
    // The last confirmation of this version is gone. A different clue may still
    // list the address from a previous version, but can no longer count it as
    // checked. A clue failure must not fence that other clue's independent reply.
    markChanged(authority, location, missing ? order : 0);
    if (found) remove(found.row.candidate);
  }

  function rejectClue(checked: Verified, reason: Outcome, reported?: string, hidden = false) {
    const { authority, clueRef, order } = checked;
    const prior = authority.outcomes.get(clueRef);
    if (prior && (prior.order >= order || reason === "CHANGED")) return;
    const target = authority.clues.get(clueRef);
    const direct = target?.clue === "URL" || !!checked.candidate;
    if (reason !== "CHANGED") {
      const locations = new Set(prior?.locations);
      if (target?.clue === "URL") locations.add(JSON.stringify([caseId, target.site, target.service, target.postId]));
      if (checked.candidate) locations.add(JSON.stringify(checked.candidate.key));
      if (reported) locations.add(reported);
      for (const location of locations) {
        loseLocation(checked, location, (hidden && reported === location) || (reason === "EMPTY" && direct));
      }
    }
    authority.outcomes.set(clueRef, { order, reason });
  }

  /** The executor calls this only on a final failure for this clue. No automatic retry. */
  function failed(plan: PublicPlan, code: string) {
    const checked = ticket(plan);
    plans.delete(plan);
    if (!checked) return;
    rejectClue(checked, failure(code));
  }

  function failure(code: string): Outcome {
    return code === "EMPTY" || code === "DENIED" || code === "UNSUPPORTED" || code === "LOOKUP_FAILED"
      ? code : "UNKNOWN";
  }

  function markChanged(authority: Authority, location: string, order = 0) {
    for (const [ref, outcome] of authority.outcomes) {
      if (outcome.locations?.has(location)) {
        authority.outcomes.set(ref, { ...outcome, order: Math.max(outcome.order, order), reason: "CHANGED" });
      }
    }
  }

  function recordChange(authority: Authority, location: string, version: number, hidden: boolean, facts?: Facts) {
    const history = authority.history.get(location);
    authority.history.set(location, { ...history, version, hidden, facts });
    markChanged(authority, location);
  }

  /** The executor consumes one complete P04/P05 reply per ticket, never one ticket per item. */
  function receiveLookup(plan: PublicPlan, response: unknown): Row[] {
    const checked = ticket(plan);
    plans.delete(plan);
    if (!checked) return [];
    const posts = publicResponse(plan, response);
    if (typeof posts === "string") {
      rejectClue(checked, failure(posts));
      return [];
    }
    if (plan.purpose === "PUBLIC") {
      const row = applyPost(checked, plan, posts[0]);
      return row ? [row] : [];
    }
    const { authority, clueRef, order } = checked;
    const previous = authority.outcomes.get(clueRef);
    const before = rows(true);
    const batch = dedupCandidate({ caseId, active: true, site: plan.site, code: "MATCH", posts, rows: before,
      issuedList: posts.map(() => crypto.randomUUID()) });
    if ("state" in batch) {
      rejectClue(checked, "UNKNOWN");
      return [];
    }
    const accepted: Row[] = [];
    const locations = new Set<string>();
    let occupied = 0;
    for (const [index, post] of posts.entries()) {
      if (live(plan.site as Site) !== authority) return [];
      if (authority.occupied?.(post.service + "/" + post.postId)) { occupied++; continue; }
      locations.add(JSON.stringify([caseId, post.site, post.service, post.postId]));
      const row = applyPost(checked, plan, post, { previous, before, result: batch.results[index] });
      if (row) accepted.push(row);
    }
    if (live(plan.site as Site) !== authority || (previous && previous.order > order)) return [];
    let incomplete = accepted.length + occupied !== posts.length;
    const addresses = new Set([...authority.clues.values()].flatMap(clue => clue.clue === "URL"
      ? [JSON.stringify([caseId, clue.site, clue.service, clue.postId])] : []));
    for (const previousLocation of previous?.locations ?? []) {
      if (locations.has(previousLocation)) continue;
      // No longer in the account result. Do not infer a deletion or fabricate a version.
      incomplete = true;
      loseLocation(checked, previousLocation, false);
      // A supplied URL has its own outstanding check. Otherwise keep the missing
      // location on the account until verified, even across repeated partial lists.
      if (!addresses.has(previousLocation)) locations.add(previousLocation);
    }
    if (live(plan.site as Site) !== authority) return [];
    authority.outcomes.set(clueRef, { order, locations, reason: incomplete ? "CHANGED" : undefined });
    return accepted;
  }

  /** Only direct addresses and visibility losses can be handled as a single publication.
   * Reject a split profile reply instead of treating the first item as the whole account. */
  function receive(plan: PublicPlan, post: PublicPost): Row | undefined {
    const checked = ticket(plan);
    plans.delete(plan);
    if (!checked) return;
    if (plan.purpose === "ACCOUNT" && post?.public !== false) {
      rejectClue(checked, "UNKNOWN");
      return;
    }
    return applyPost(checked, plan, post);
  }

  function applyPost(checked: Verified, plan: PublicPlan | { site: Site; purpose: "LIST" }, post: PublicPost, batch?: BatchItem): Row | undefined {
    // A consumed ticket needs an outcome even if the peer supplied no usable publication.
    const reject = (reason: Outcome, location?: string, hidden?: boolean) => {
      if (!batch) rejectClue(checked, reason, location, hidden);
      return undefined;
    };
    if (network && !network.delegate("Planner", "Normalizer")) return reject("UNKNOWN");
    if (post?.site !== plan.site || !isSiteService(post.site, post.service) || !isPostId(post.postId) ||
        (plan.purpose === "ACCOUNT" ? post.alias !== plan.alias :
          plan.purpose === "PUBLIC" && (post.service !== plan.service || post.postId !== plan.postId))) return reject("UNKNOWN");
    const location = JSON.stringify([caseId, post.site, post.service, post.postId]);
    const previous = batch ? batch.previous : checked.authority.outcomes.get(checked.clueRef);
    const history = checked.authority.history.get(location);
    const stale = (history?.missingAt ?? 0) > checked.order ||
      (previous && previous.order > checked.order && (batch || (previous.reason && previous.reason !== "CHANGED")));
    // A malformed version cannot order publications. Use the same attempt ordering as a
    // failed lookup, including for private replies that omit a version.
    if (!isVersion(post.version)) return stale ? reject("CHANGED") : reject("UNKNOWN", location, post.public === false);
    if (history?.version !== undefined && (post.version < history.version ||
        (history.hidden && post.version === history.version))) return reject("CHANGED");
    const last = Math.max(checked.order, previous?.order ?? 0);
    // Include quarantined identities for D08 only. A lower version must
    // never be admitted, and a higher version retires the old check.
    const all = batch?.before ?? rows(true);
    if (sources.get(plan.site as Site) !== checked.authority || checked.authority.work.signal.aborted) return;
    const existing = all.find(row => sameKey(row.key, [caseId, post.site, post.service, post.postId]));
    // Attempt order controls admission, post version controls invalidation. A response that
    // lost a race with a failed refresh must never create a candidate, but can still establish
    // that another clue's result is too old. Keep only this bound inside the same live grant.
    if (stale || (existing && (candidates.get(existing.candidate)?.suspendedAt ?? 0) > checked.order)) {
      const hidden = post.public !== true || post.code !== "MATCH" ||
        ((history?.missingAt ?? 0) > checked.order && (!existing || existing.version < post.version));
      const facts = mergeFacts(history, post, checked.order, true);
      if (hidden || !existing || existing.version < post.version) {
        recordChange(checked.authority, location, post.version, hidden, hidden ? undefined : facts);
        if (existing) remove(existing.candidate);
      } else {
        const stored = candidates.get(existing.candidate)!;
        checked.authority.history.set(location, { ...history, facts });
        if (stored.post.conflict !== facts.conflict?.value || stored.post.relation !== facts.relation?.value) {
          stored.post = { ...stored.post, conflict: facts.conflict?.value, relation: facts.relation?.value };
          invalidate(existing.candidate);
        }
      }
      return reject("CHANGED");
    }
    if (post.public !== true || post.code !== "MATCH") {
      const locations = new Set(previous?.locations);
      locations.add(location);
      checked.authority.outcomes.set(checked.clueRef, { locations, order: last, reason: "CHANGED" });
      recordChange(checked.authority, location, post.version, true);
      if (existing) remove(existing.candidate);
      return;
    }
    const result = batch?.result ?? dedupCandidate({ caseId, active: true, post, rows: all, issued: crypto.randomUUID() });
    if ("state" in result) return reject(existing && post.version < existing.version ? "CHANGED" : "UNKNOWN");
    const { key, candidate, version } = result;
    const facts = mergeFacts(history, post, checked.order);
    checked.authority.history.set(location, { ...history, version, hidden: false, facts });
    if (!batch && plan.purpose !== "LIST") {
      // A list tracks each location in listing.known across page boundaries
      // and rescans. An additional outcome per page would count the same gap
      // twice and retain stale CHANGED flags after a confirmed new revision.
      checked.authority.outcomes.set(checked.clueRef, { locations: new Set([location]), order: last });
    }
    const { site, service, postId, code } = post;
    const relation = facts.relation?.value, conflict = facts.conflict?.value;
    const publication = { site, service, postId, version, code, public: true,
      ...(post.caption && post.tag ? {caption:post.caption, tag:post.tag} : {}),
      displayName: post.displayName, duration: post.duration, bio: post.bio, alias: post.alias, relation, conflict };
    if (existing && !result.review) {
      const stored = candidates.get(candidate)!;
      stored.suspendedAt = undefined;
      stored.confirmedBy.add(checked.clueRef);
      if (plan.purpose === "LIST") return structuredClone(existing);
      if (!publication.caption || checked.order < stored.order) {
        if (stored.post.caption && stored.post.tag) {
          publication.caption = stored.post.caption;
          publication.tag = stored.post.tag;
        }
      }
      if (checked.order < stored.order && !stored.listedOnly) {
        publication.duration = stored.post.duration;
        publication.displayName = stored.post.displayName;
        publication.bio = stored.post.bio;
        publication.alias = stored.post.alias;
      }
      stored.listedOnly = false;
      stored.order = Math.max(stored.order, checked.order);
      // Completing a missing P05 length at the same revision is not a replacement.
      // A changed or lost length, alias or display name still cancels the old preparation.
      if (stored.post.duration === undefined && publication.duration !== undefined) {
        stored.post.duration = publication.duration;
      }
      if (stored.post.caption !== publication.caption || stored.post.tag !== publication.tag ||
          stored.post.displayName !== publication.displayName || stored.post.duration !== publication.duration ||
          stored.post.bio !== publication.bio || stored.post.alias !== publication.alias ||
          stored.post.relation !== relation || stored.post.conflict !== conflict) {
        stored.post = publication;
        invalidate(candidate);
      }
      return structuredClone(existing);
    }
    if (existing) remove(existing.candidate);
    if (checked.authority.work.signal.aborted || sources.get(plan.site as Site) !== checked.authority) return;
    const row = { key, candidate, version };
    candidates.set(candidate, { row, authority: checked.authority, order: checked.order, listedOnly: plan.purpose === "LIST",
      confirmedBy: new Set([checked.clueRef]),
      disposals: new Set(), post: publication });
    return structuredClone(row);
  }

  /** P01 advances the version on every visibility change. Never accept a fresh replay of a
   * version already known to be private, even after its D08 row has been discarded. */
  function unavailable(ref: string, version: number) {
    const row = current(ref);
    if (!row || (isVersion(version) && version < row.version)) return;
    if (!isVersion(version)) version = row.version;
    recordChange(candidates.get(ref)!.authority, JSON.stringify(row.key), version, true);
    remove(ref);
  }

  /** A K03 refresh is issued by the executor against this exact live candidate.
   * It is never planned from a model-supplied location. */
  function confirmPublication(row: Row, response: unknown) {
    const latest = current(row.candidate);
    if (!latest || latest.version !== row.version || !sameKey(latest.key, row.key)) return false;
    const [, site, service, postId] = latest.key;
    const plan = { site, service, postId, remaining: 1, purpose: "PUBLIC" as const };
    const posts = publicResponse(plan, response);
    if (typeof posts === "string") {
      if (posts === "EMPTY") unavailable(row.candidate, row.version);
      return failure(posts) === "UNKNOWN" ? "UNKNOWN" as const : false;
    }
    const fresh = posts[0];
    if (fresh.version < row.version) return false;
    const authority = candidates.get(row.candidate)!.authority;
    const checked = { authority, generation: authority.grant.grant, candidate: latest, order: ++order, clueRef: row.candidate };
    const received = applyPost(checked, plan, fresh);
    return received?.version === row.version && received.candidate === row.candidate;
  }

  function sameFacts(a: unknown, b: unknown, depth = 0): boolean {
    if (Object.is(a, b)) return true;
    if (depth > 6) return false;
    if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length &&
      Array.from(a).every((v, i) => sameFacts(v, b[i], depth + 1));
    if (!isPlainRecord(a) || !isPlainRecord(b)) return false;
    // A form can omit an unanswered optional field on revision. Explicit
    // false, null and a missing answer remain distinct.
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    return Array.from(keys).every(k => sameFacts(Object.hasOwn(a,k) ? a[k] : undefined,
      Object.hasOwn(b,k) ? b[k] : undefined, depth + 1));
  }

  // Account edits change eligibility and invalidate affected approvals. They do
  // not restate the original age or permission answers the user has corrected.
  let correctionRevision = record.statement?.claim.revision;
  function reviseStatement(next: unknown) {
    const before = record.statement?.claim;
    if (closed || !before || !isPlainRecord(next) || before.id !== next.id ||
        !isVersion(before.revision) || !isVersion(next.revision) || next.revision <= before.revision) return false;
    const updated = bindIntake({ ...record.eligible, person: record.person, statement: next });
    if (!("statement" in updated) || !updated.statement) return false;
    const after = updated.statement.claim;
    const { revision: oldRevision, accounts: oldAccounts, ...oldAnswers } = before;
    const { revision: newRevision, accounts: newAccounts, ...newAnswers } = after;
    // A name correction can remove an earlier declaration of unauthorized
    // operation. It cannot add one or relax an exclusion.
    const {identity:oldName, unauthorized:wasDenied, otherOperator:wasOther, ...oldRest} = oldAnswers;
    const {identity:newName, unauthorized:isDenied, otherOperator:isOther, ...newRest} = newAnswers;
    const exclusions = (accounts: unknown) => Array.isArray(accounts) ? accounts.filter(account =>
      !isPlainRecord(account) || account.own !== false || account.allowed !== false || account.takenOver !== false) : accounts;
    const nameOnly = oldName !== newName && isExactText(newName) && !isOther && !isDenied &&
      sameFacts(oldRest,newRest) && (sameFacts(oldAccounts,newAccounts) || sameFacts(exclusions(oldAccounts),newAccounts));
    if (!nameOnly && (sameFacts(oldAccounts, newAccounts) || !sameFacts(oldAnswers, newAnswers))) correctionRevision = newRevision;
    const unchanged = (post: PublicPost) => {
      if (nameOnly) return post.site !== "SOCIAL" || !record.eligible.types.includes("IMPERSONATION") ||
        (!maskedBio(post.bio,oldName) && !maskedBio(post.bio,newName));
      // A change confined to exceptions for other locations does not revise this post's evidence.
      // A revision with no such scoped difference always invalidates, even if the text was restored.
      const other = (claim: Record<string, unknown>) => {
        const { revision, exceptions = [], accounts, ...rest } = claim;
        if (!Array.isArray(exceptions) || !Array.from(exceptions).every(isExactText)) return;
        return { rest, excepted: exceptions.includes(post.service + "/" + post.postId),
          account: accountFacts(claim, post.site, post.alias), exceptions, accounts };
      };
      const a = other(before), b = other(after);
      if (!a || !b || a.account === "UNKNOWN" || a.account !== b.account || a.excepted !== b.excepted) return false;
      return sameFacts(a.rest, b.rest) &&
        (!sameFacts(a.exceptions, b.exceptions) || !sameFacts(a.accounts, b.accounts));
    };
    record.statement = updated.statement;
    if (nameOnly && declared?.claim === before) declared.claim = after;
    for (const [ref, candidate] of candidates) {
      if (unchanged(candidate.post)) {
        candidate.evidenceVersion ??= oldRevision;
        continue;
      }
      candidate.evidenceVersion = undefined;
      if (!nameOnly) checks.forget(ref);
      invalidate(ref);
    }
    return true;
  }

  // A declaration belongs to a single file registration and the original statement.
  // It cannot outlive withdrawal, a file replacement or a revision of the statement.
  let declared: { claim: object; material: string; sites: Site[]; signal: AbortSignal } | undefined;
  function scopedClaim(claim: Record<string, unknown>) {
    if (!declared || declared.signal.aborted || declared.claim !== claim) return claim;
    return { ...claim, copies: { material: declared.material, sites: declared.sites,
      denied: claim.denied, change: claim.change } };
  }

  // A discovery grant never changes into a broader search grant. The
  // visitor may ask about potential harms on the current matches only. A
  // separate, version-bound description is still needed for each draft.
  type ReviewReason = import("../eligibility/check-eligibility.ts").HarmType;
  let reviewRows = new WeakMap<Row,{type: ReviewReason; identity?: string}>();
  const profiles = new WeakMap<Row,{profile:string; statement:object; signal:AbortSignal}>();
  function reviewBio(ref:string) {
    const row=current(ref);
    const statement=record.statement;
    if(!row || !statement || !reviewScope(ref)?.types.includes("IMPERSONATION")) return;
    const candidate=candidates.get(ref);
    if(!candidate || candidate.listedOnly || candidate.post.public!==true || candidate.post.conflict) return;
    const profile=maskedBio(candidate.post.bio, reviewRows.get(row)?.identity ?? statement.claim.identity);
    if(!profile || current(ref)!==row) return;
    const previous=profiles.get(row);
    if(previous?.statement===statement && !previous.signal.aborted && previous.profile===profile) return;
    return {profile, confirm(signal:AbortSignal) {
      if (!signal.aborted && record.statement===statement && current(ref)===row && candidate===candidates.get(ref))
        profiles.set(row,{profile,statement,signal});
    }};
  }
  function availableForReview() {
    if (closed || record.eligible.type !== null || !record.statement) return [];
    return rows().filter(row => !reviewRows.has(row) && !candidates.get(row.candidate)?.listedOnly &&
      checks.matched(row.candidate, "FACE_PAST"));
  }
  function offerDiscoveryReview() {
    const snapshot = availableForReview();
    if (!snapshot.length) return;
    let used = false;
    const generation = reviewRows;
    const targets = snapshot.map(row => {
      const {service,postId}=candidates.get(row.candidate)!.post;
      return service+"/"+postId+" v"+row.version;
    });
    return Object.assign((type: ReviewReason, identity?: string, overrides: (ReviewReason | undefined)[] = [], site?:Site) => {
      if (used || generation !== reviewRows || !isHarmType(type)) return false;
      const reasons=snapshot.map((_,i)=>overrides[i] ?? type);
      if (reasons.some(reason=>!isHarmType(reason))) return false;
      if (reasons.includes("IMPERSONATION") && (!isExactText(identity) || identity.length > 100 || /[\r\n]/.test(identity))) return false;
      used = true;
      const liveRows = availableForReview();
      if (snapshot.length !== liveRows.length || snapshot.some((row,i) => row !== liveRows[i])) return false;
      if (site && !snapshot.some(row=>row.key[1]===site)) return false;
      snapshot.forEach((row,i)=>{
        if (!site || row.key[1]===site) reviewRows.set(row,{type:reasons[i], identity:reasons[i]==="IMPERSONATION"?identity:undefined});
      });
      return true;
    },{targets});
  }
  function reviewScope(ref: string) {
    if (closed) return;
    const e = record.eligible;
    if (e.type !== null) return e;
    const row = current(ref);
    if (!row || !reviewRows.has(row) || !checks.matched(ref, "FACE_PAST")) return;
    const { type } = reviewRows.get(row)!;
    return { caseId, subject:e.subject, region:e.region, intimate:null, type, types:[type] };
  }

  // Only for the in-tab form controller. Never part of plannerView, a tool or a restored case.
  function formSource(ref: string) {
    const eligible = reviewScope(ref);
    if (!eligible) return;
    if (network && !network.delegate("Planner", "Drafter")) return;
    const row = current(ref);
    const statement = record.statement;
    if (!row || candidates.get(ref)?.listedOnly) return;
    const { post } = candidates.get(ref)!;
    const { service, postId, site, alias } = post;
    const target = service + "/" + postId;
    const claim = statement && scopedClaim(statement.claim);
    const scope = claim?.copies;
    const same = checks.sameContent(ref);
    if (current(ref) !== row || record.statement !== statement) return;
    const explicit = Array.isArray(claim?.targets) && claim.targets.includes(target);
    const copy = !!same && isPlainRecord(scope) && scope.material === same.material &&
      Array.isArray(scope.sites) && scope.sites.includes(site) && scope.sites.every(s => s === "SOCIAL" || s === "VIDEO");
    const account = claim && accountFacts(claim, site, alias);
    const relation = account ?? post.relation;
    const declared = account === "AUTHORIZED" && Array.isArray(claim?.accounts) ?
      claim.accounts.find(a=>a.site===site && a.alias===alias) : undefined;
    const exception = Array.isArray(claim?.exceptions) && claim.exceptions.includes(target) ? "POST" as const :
      relation === "AUTHORIZED" ? (declared?.own ? "OWN" as const : "ALLOWED" as const) :
      relation === "COMPROMISED" ? "TAKEOVER" as const : undefined;
    const excluded = exception!==undefined && exception!=="TAKEOVER";
    const invalid = !claim || !isExactText(claim.id) || !isVersion(claim.revision) ||
      !Array.isArray(claim.targets) || !Array.from(claim.targets).every(isExactText) ||
      (claim.exceptions !== undefined && (!Array.isArray(claim.exceptions) || !Array.from(claim.exceptions).every(isExactText))) ||
      post.conflict || (relation !== undefined && !openRelation(relation)) ||
      (account && post.relation && account !== post.relation);
    const review = reviewRows.get(row);
    const applicable = !invalid && !excluded && (explicit || copy || review?.type === "NCII");

    const match = checks.matched(ref);
    const candidate = candidates.get(ref);
    if (!candidate || current(ref) !== row || record.statement !== statement) return;
    const discovery = !!candidate.authority.listing && !explicit &&
      ![...candidate.confirmedBy].some(id => candidate.authority.clues.has(id));
    const canDescribe = match && !applicable && !invalid && !excluded && !!alias &&
      service !== "PROFILE" && eligible.types.includes("SYNTHETIC");
    // A general denial cannot identify a newly discovered operator. Only
    // request this fact where D09 already has a complete matching bio.
    const declaredOperator = explicit && claim?.otherOperator === true && claim.unauthorized === true;
    const namedAccount = [...candidate.confirmedBy].some(id => candidate.authority.clues.get(id)?.clue === "ACCOUNT");
    const attestation=profiles.get(row);
    const operatorEligible = (explicit || discovery || namedAccount) &&
      !declaredOperator && !invalid && !excluded && !relation &&
      !!alias && site === "SOCIAL" && eligible.types.includes("IMPERSONATION");
    const askOperator = operatorEligible && attestation?.statement===statement && !!attestation && !attestation.signal.aborted &&
      attestation.profile===maskedBio(post.bio,review?.identity ?? claim?.identity);
    return structuredClone({ row, post, person: record.person, target, applicable, excluded, exception, match, discovery, canDescribe,
      // Surface a possible bio review before preparation consent. This does
      // not attest the profile or authorize an operator question.
      ...(discovery && operatorEligible && !askOperator && reviewBio(ref) && { pendingBio:true }),
      ...(askOperator && { askOperator:true }),
      matchedCopy:match && checks.matched(ref, "COPY"),
      eligible: { caseId, subject: eligible.subject, region: eligible.region, type: eligible.type,
        types: eligible.types, intimate: eligible.intimate },
      facts: claim?.id, revision: candidates.get(ref)?.evidenceVersion ?? claim?.revision, correctionRevision,
      ...(applicable && (copy || isExactText(claim?.material)) &&
        {materialBasis:copy ? "SAME_CONTENT" as const : "DECLARED" as const}),
      material: applicable ? (copy && same ? [same.material, same.materialRevision] :
        isExactText(claim?.material) ? [claim.material] : [target, row.version]) : undefined,
      age: applicable ? claim?.ageAtCreation : undefined,
      intimate: applicable ? claim?.private : undefined,
      denied: applicable && (explicit || (isPlainRecord(scope) && scope.denied === true)) ? claim?.denied : undefined,
      change: applicable && (explicit || (isPlainRecord(scope) && scope.change === claim?.change)) ? claim?.change : undefined });
  }

  function evidence(ref: string, answers?: ConfirmedFacts) {
    const eligible = reviewScope(ref);
    if (!eligible) return hold;
    const row = current(ref);
    const statement = record.statement;
    if (!row || !statement || statement.caseId !== caseId || statement.person !== record.person) return hold;
    const { post } = candidates.get(ref)!;
    const { person } = statement;
    const revision = candidates.get(ref)!.evidenceVersion;
    let claim = scopedClaim(statement.claim);
    const review = reviewRows.get(row);
    if (record.eligible.type === null) {
      if (!review || !answers) return hold;
      // Do not inherit allegations or copy permissions from an intake statement.
      claim = {id:claim.id, revision:claim.revision, accounts:claim.accounts, exceptions:claim.exceptions, identity:review.identity, targets:[]};
      if (review.type === "SYNTHETIC" && !answers.forPost) return hold;
      if (review.type === "IMPERSONATION" && !answers.operator) return hold;
      if (review.type === "NCII") {
        if (answers.privacyPost?.ref !== ref || answers.privacyPost.version !== row.version || answers.private !== true || answers.denied !== true) return hold;
        claim.targets=[post.service + "/" + post.postId];
      }
    }
    if (revision) claim = { ...claim, revision };
    if (answers) {
      const source = formSource(ref);
      if (!source || current(ref) !== row) return hold;
      if (answers.operator) {
        if (!source.askOperator || answers.operator.ref !== ref || answers.operator.version !== row.version) return hold;
        // Keep independent facts already bound to this post. An uncovered
        // operator never inherits the visitor's facts from another target.
        const named = Array.isArray(claim.targets) && claim.targets.includes(source.target);
        claim = { ...(named ? claim : { id:claim.id, revision:claim.revision, accounts:claim.accounts,
          exceptions:claim.exceptions, identity:claim.identity }),
          targets:[source.target], unauthorized:true, otherOperator:true };
      }
      if (answers.forPost) {
        // Build a single new statement. Neither the original facts, a global
        // exception override nor a similarity score can supply its allegation.
        if (!source.canDescribe || answers.forPost.ref !== ref || answers.forPost.version !== row.version ||
            !isExactText(answers.change)) return hold;
        claim = { id:claim.id, revision:claim.revision, accounts:claim.accounts, exceptions:claim.exceptions,
          targets:[source.target], change:answers.change,
          ...(answers.operator && { identity:claim.identity,otherOperator:true,unauthorized:true }) };
      } else if (source.applicable) {
        claim = { ...claim };
        if ("private" in answers) claim.private = answers.private;
        if ("denied" in answers) claim.denied = answers.denied;
        if ("change" in answers) claim.change = answers.change;
        if (isPlainRecord(claim.copies)) {
          const copies = { ...claim.copies };
          if ("denied" in answers) copies.denied = answers.denied;
          if ("change" in answers) copies.change = answers.change;
          claim.copies = copies;
        }
      }
    }
    const account = accountFacts(claim, post.site, post.alias);
    const declaredOther = claim.otherOperator === true && Array.isArray(claim.targets) &&
      claim.targets.includes(post.service + "/" + post.postId);
    const relation = account ?? post.relation ?? (declaredOther ? "OTHER" : undefined);
    const conflict = post.conflict === true || !!(account && post.relation && account !== post.relation) ||
      (declaredOther && relation !== "OTHER");
    const same = checks.sameContent(ref);
    if (current(ref) !== row || record.statement !== statement) return hold;
    const proof = same && isExactText(claim.id) && isVersion(claim.revision) ?
      { ...same, ...row, person, facts: claim.id, revision: claim.revision } : undefined;
    const attestation=profiles.get(row);
    const change=answers && "change" in answers ? answers.confirmedChange : statement.claim.confirmedChange;
    return checkEvidence({ ...statement, claim, ...row, types: eligible.types, site: post.site,
      publication: post, relation, conflict }, proof, {
        change: isExactText(change) ? change : undefined,
        profile: attestation?.statement===statement && !attestation.signal.aborted ? attestation.profile : undefined,
      });
  }

  /** Desk-only handoff before finishing the search. A separately authorized preparation owns
   * the minimal D10 result and its lifetime. It receives no search material or right to send. */
  function prepare(ref: string, type: string, previewRef: string, readReportGrant: () => Grant | undefined,
    readPreview?: (row: Row) => string | null | undefined, answers?: ConfirmedFacts) {
    const selected = current(ref);
    if (!selected || !readPreview || !isExactText(previewRef)) return hold;
    const authorized = () => {
      const grant = readReportGrant();
      if (!grant || grant.active !== true || grant.caseId !== caseId ||
          !isExactText(grant.grant) || !Array.isArray(grant.sites) || grant.sites.length !== 1 ||
          grant.sites[0] !== selected.key[1] || !Array.isArray(grant.purposes) ||
          grant.purposes.length !== 1 || grant.purposes[0] !== "REPORT") return;
      const basis = evidence(ref, answers);
      if (current(ref) !== selected || !("qualified" in basis)) return;
      const { context } = candidates.get(ref)!.authority;
      if (grant.account !== context.account || grant.session !== context.session) return;
      const target = selectDraftTarget({ ...selected, ...basis, type, previewRef });
      if ("purpose" in target) return { id: grant.grant, target };
    };
    try {
      const before = authorized();
      if (!before || readPreview(structuredClone(selected)) !== previewRef) return hold;
      // R05 is a local graph check. Bind Drafter to this verified D10 row;
      // a changed version or grant invalidates the handoff below.
      if (network && !network.delegate("Planner", "Drafter", {publicRefs:[selected.candidate],candidateRef:ref})) return hold;
      // Resolving a preview can invalidate the grant, the statement or the candidate.
      const after = authorized();
      if (after?.id !== before.id || after.target.facts !== before.target.facts ||
          after.target.evidenceVersion !== before.target.evidenceVersion) return hold;
      if (after.target.type === "SYNTHETIC") {
        const change = answers && "change" in answers ? answers.confirmedChange : record.statement?.claim.confirmedChange;
        if (!isExactText(change)) return hold;
        attestTarget(after.target,change);
      }
      return after.target;
    } catch { return hold; }
  }

  function onDiscard(ref: string, version: number, dispose: () => void) {
    if (current(ref)?.version !== version) return dispose();
    candidates.get(ref)!.disposals.add(dispose);
  }

  function request(kind: Kind, choice: Choice, sites: readonly Site[] = []) {
    if (closed) return;
    if (record.eligible.type === null && kind !== "FACE_PAST") return;
    const bindings = [...sources.keys()].flatMap(site => {
      const authority = live(site);
      if (!authority) return [];
      const { context, work } = authority;
      const { account, session, expires } = context;
      return [{ site, account, session, expires, valid: () => !work.signal.aborted && stillCurrent(site, context) }];
    });
    const signal = checks.request(kind, choice, bindings);
    if (signal && kind === "COPY" && record.statement && choice.material && sites.length &&
        sites.every(site => site === "SOCIAL" || site === "VIDEO")) {
      declared = { claim: record.statement.claim, material: choice.material, sites: [...sites], signal };
      signal.addEventListener("abort", () => {
        if (declared?.signal === signal) declared = undefined;
      }, { once: true });
    }
    return signal;
  }

  function match(proposal: unknown, budget: Budget, receivePhoto?: ReceivePhoto) {
    if (closed || !isPlainRecord(proposal) || Object.keys(proposal).some(k => !["candidateRef", "kind"].includes(k))) {
      return Promise.resolve(undefined);
    }
    const { candidateRef, kind } = proposal;
    if (!isExactText(candidateRef) || (kind !== "COPY" && kind !== "FACE_PAST")) return Promise.resolve(undefined);
    const publicRefs = rows().map(row => row.candidate);
    if (network) {
      if (!network.delegate(network.start, "Planner", { publicRefs, candidateRef })) return Promise.resolve(undefined);
    } else {
      const decision = nextAction({ start: "Intake", agent: "Intake", instructions: "Check a public candidate",
        message: "", ready: true, browser: true, budgetAllowed: true, allowed: ["Planner"],
        publicRefs, modelAnswer: { delegate: "Planner", candidateRef } });
      if (!("candidateRef" in decision) || decision.candidateRef !== candidateRef) return Promise.resolve(undefined);
    }
    return checks.run(candidateRef, kind, budget, receivePhoto);
  }

  /** For progress, plannerView and finish pass the internal step projection (remote already used).
   * plan() instead takes the executor's projection including its one proposed remote attempt. */
  function progress(budget: Budget) {
    checks.refreshFace();
    const list = rows();
    const result = checks.progress(list, budget);
    const emptyLists: Site[] = [];
    const coverage: ListCoverage[] = [];
    const incomplete = new Set(result.skipped.map(check => check.candidateRef));
    const held = new Set(result.performed.filter(check => check.finding?.recheck).map(check => check.candidateRef));
    for (const check of result.skipped) {
      if (["HOLD", "ERROR", "UNKNOWN", "CHANGED"].includes(check.reason)) held.add(check.candidateRef);
    }
    const unchecked: { site: Site; reason: Outcome | Gap | "PENDING" | "BUDGET" | "LIMIT" }[] = [];
    const projected = { ...budget.projected, remote: budget.projected?.remote + 1 };
    const next = checkBudget({ ...budget, projected, remoteStep: true });
    const pending = "allowed" in next ? "PENDING" :
      !budget.restored && next.state === "OVER_BUDGET" && next.limit && budget.extendable?.includes(next.limit)
        ? "BUDGET" : "LIMIT";
    for (const site of sources.keys()) {
      const authority = live(site);
      if (!authority) continue;
      const scan = authority.listing;
      if (scan) {
        // Count locations, not checks. A post can need both COPY and FACE_PAST.
        // The protocol has no total. Missing known locations are included in
        // unchecked, while the size of any unread tail remains unknown.
        let known = scan.known.size;
        if (scan.reuse && !scan.reuse.aborted) {
          for (const candidate of candidates.values()) {
            if (candidate.authority === authority && reused(candidate) && scan.known.has(JSON.stringify(candidate.row.key))) known--;
          }
        }
        let missing = known, checked = 0, onHold = 0;
        for (const row of list) {
          if (row.key[1] !== site || !scan.known.has(JSON.stringify(row.key))) continue;
          missing--;
          if (held.has(row.candidate)) onHold++;
          else if (!incomplete.has(row.candidate) && !candidates.get(row.candidate)?.listedOnly) checked++;
        }
        coverage.push({ site, known, checked, held: onHold, unchecked: known - checked - onHold,
          missing, moreUnknown: !scan.done, cursorRejected: !!scan.restart });
        if (scan.empty && !known) emptyLists.push(site);
        if (!scan.done) unchecked.push({ site, reason: scan.failed ?? "LIST_PENDING" });
        else if (missing) unchecked.push({ site, reason: "CHANGED" });
      }
      for (const ref of authority.clues.keys()) {
        const outcome = authority.outcomes.get(ref);
        if (!outcome) unchecked.push({ site, reason: pending });
        else if (outcome.reason) unchecked.push({ site, reason: outcome.reason });
      }
      for (const [ref, entry] of authority.outcomes) {
        if (!authority.clues.has(ref) && entry.reason) unchecked.push({ site, reason: entry.reason });
      }
    }
    // A page tells us where to look, not what the public post says.
    const listed = list.filter(row => candidates.get(row.candidate)?.listedOnly);
    for (const row of listed) unchecked.push({ site: row.key[1] as Site, reason: "LIST_ONLY" });
    for (const [site, reason] of gaps) unchecked.push({ site, reason });
    const state = result.state === "REPLAN" || unchecked.some(item => item.reason === "PENDING") ? "REPLAN" :
      result.state === "WAIT" ? "WAIT" : result.state === "CONTINUE" || unchecked.some(item => item.reason === "BUDGET")
        ? "CONTINUE" : !list.length || unchecked.length ? "HOLD" : result.state;
    return { ...result, coverage, emptyLists, unchecked, state, types: [...record.eligible.types], investigated: list.length - listed.length,
      representativeOnly: list.some(row => row.key[1] === "VIDEO") };
  }

  /** Called on a proposed finish, and again after a D17 decision. Continuing never grants
   * authority or changes an R06 counter. A fresh budget comes from the executor. */
  function finish(budget: Budget, choice?: "STOP" | "VIEW" | "CONTINUE") {
    const report = progress(budget);
    if (choice === "VIEW") return { ...report, state: "HOLD" };
    if (choice === "STOP" || report.state === "CHECKED" || report.state === "HOLD") {
      close();
      return { ...report, state: choice === "STOP" ? "STOPPED" : report.state };
    }
    return report;
  }

  function plannerView(budget: Budget) {
    const { performed, skipped } = progress(budget);
    const clues = [...sources.keys()].flatMap(site => {
      const authority = live(site);
      if (!authority) return [];
      // Offer only untried clues. CHANGED remains a gap until the executor
      // supplies a verified refresh, never an automatic retry by the Planner.
      return [...authority.clues].filter(([id]) => !authority.outcomes.has(id))
        .map(([clueRef, clue]) => ({ clueRef, site, clue: clue.clue }));
    });
    return { types: [...record.eligible.types], clues, publicRefs: rows().map(row => row.candidate),
      checks: [...performed.map(({ candidateRef, kind }) => ({ candidateRef, kind, status: "CHECKED" })),
        ...skipped.map(({ candidateRef, kind, reason }) => ({ candidateRef, kind, status: reason }))] };
  }

  function close() {
    closed = true;
    lifetime.abort();
    for (const site of sources.keys()) withdraw(site);
    checks.close();
    gaps.clear();
    excludedSites.clear();
    record.statement = undefined;
    record.eligible.clue = undefined;
    record.eligible.types = [];
    record.clues = [];
  }

  return { network, eligibility: () => closed ? undefined : structuredClone(record.eligible),
    authorize, exclude, include, excluded: (site:Site)=>excludedSites.has(site), reopenTarget, publicScope, access, nextPage, releasePage, receivePage, holdPage, pageState, confirmPublication, reviseStatement,
    rejectCursor, restartList, listRestart: (site: Site) => live(site)?.listing?.restart,
    // A pending cursor is not dispatchable until this site's reference is ready.
    pageReady: (site: Site) => pageState(site) === "PENDING" &&
      (record.eligible.type !== null || checks.faceReady(site)),
    firstDiscoveryPage: (site: Site) => record.eligible.type === null && live(site)?.listing?.cursor === null,
    pageCurrent: (site: Site, request: PageRequest) => live(site)?.listing?.active?.request === request,
    // Local D08 inventory includes locations that are not draftable.
    candidateVersions: () => rows().map(({candidate:ref,key,version})=>({
      ref,version,site:key[1] as Site,service:key[2],target:key[2]+"/"+key[3],
      listedOnly:!!candidates.get(ref)?.listedOnly,
    })),
    offerDiscoveryReview, reviewBio, formSource, formRefs: () => rows().filter(row => !candidates.get(row.candidate)?.listedOnly).map(row => row.candidate),
    candidate: (ref: string) => structuredClone(current(ref)),
    identityLookups: () => record.eligible.types.includes("IMPERSONATION")
      ? rows().filter(row => candidates.get(row.candidate)?.listedOnly)
        .map(row => ({ site: row.key[1] as Site, type: "IMPERSONATION" as const, candidateRef: row.candidate }))
      : [],
    changedClue(site: Site, ref: string) {
      const authority = live(site);
      const outcome = authority?.outcomes.get(ref);
      if (outcome?.reason === "CHANGED") return true;
      // A newer list-only revision replaced the verified URL. Derive the
      // gap from the live row so a subsequent confirmation clears it, without
      // counting the same location a second time in progress().
      if (!authority || authority.clues.get(ref)?.clue !== "URL" || !outcome?.locations) return false;
      return [...candidates.values()].some(entry => entry.authority === authority && entry.listedOnly &&
        !entry.suspendedAt && outcome.locations!.has(JSON.stringify(entry.row.key)));
    },
    valid: (plan: PublicPlan) => Boolean(ticket(plan)), plan, receive, receiveLookup, failed, unavailable, evidence, prepare, onDiscard, request, match,
    progress, finish, plannerView, withdraw, checkBasis: checks.checkBasis,
    prepareCopy: checks.prepareCopy, prepareFaces: checks.prepareFaces,
    discardPausedPhotos: checks.discardPausedPhotos,
    skipPhoto: checks.skip, revoke(kind:Kind) {
      if (kind==="FACE_PAST") reviewRows = new WeakMap();
      return checks.withdraw(kind);
    }, closed: lifetime.signal, close };
}
