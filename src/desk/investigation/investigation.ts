import { checkBudget } from "../../runtime/engine/check-budget.ts";
import { nextAction } from "../../runtime/engine/next-action.ts";
import { ALLOWED } from "../address/check-address.ts";
import { dedupCandidate, isVersion, sameKey, type Row } from "../candidates/dedup-candidate.ts";
import { isExactText, isHarmType, isPlainRecord } from "../eligibility/check-eligibility.ts";
import { checkEvidence } from "../evidence/check-evidence.ts";
import { issueGrant, type Grant } from "../grants/issue-grant.ts";
import { planNextAction, type Plan } from "../planner/plan-next-action.ts";
import { localChecks, retire, type Budget } from "./checks.ts";
import type { Choice, Kind } from "./device.ts";
import { bindIntake, invalid, type Clue, type Intake, type Site } from "./intake.ts";

export type Context = {
  caseId: string; person: string; tab: string; space: number;
  account: string; session: string; site: string; origin: string; expires: number;
};
export type PublicPost = {
  site: string; service: string; postId: string; version: number; public: boolean; code: string;
  alias?: string; bio?: string; relation?: string; conflict?: boolean;
};
type Consent = { lookup: boolean; scope: "TARGETS" | "LIST"; explore?: boolean };
type Authority = {
  grant: Grant; context: Context; scope: Consent["scope"]; clues: Map<string, Clue>;
  timer: ReturnType<typeof setTimeout>;
};
export type PublicPlan = Extract<Plan, { purpose: string }>;
type Ticket = { authority: Authority; clueRef: string; revision: number };
type Candidate = { row: Row; post: PublicPost; authority: Authority; disposals: Set<() => void> };

const hold = { state: "HOLD" } as const;

function validContext(value: Context | undefined, site: Site, intake: Intake): value is Context {
  return !!value && value.caseId === intake.eligible.caseId && value.person === intake.person &&
    [value.account, value.session, value.tab].every(isExactText) && isVersion(value.space) &&
    value.site === site && ALLOWED.some(item => item.site === site && "https://" + item.host === value.origin) &&
    Number.isSafeInteger(value.expires) && Date.now() < value.expires;
}

function sameContext(a: Context, b: Context) {
  return a.tab === b.tab && a.space === b.space && a.account === b.account && a.session === b.session &&
    a.origin === b.origin && a.expires === b.expires;
}

/** 'read' and 'receive' are desk/executor interfaces. Only plan, match proposals and a redacted
 * view may cross the Planner boundary. No public tool is called by this module. */
export function startInvestigation(input: unknown, read: (site: Site) => Context | undefined) {
  const intake = bindIntake(input);
  if ("state" in intake) return intake;
  return investigation(intake, read);
}

function investigation(record: Intake, read: (site: Site) => Context | undefined) {
  const caseId = record.eligible.caseId;
  const sources = new Map<Site, Authority>();
  const candidates = new Map<string, Candidate>();
  const plans = new WeakMap<PublicPlan, Ticket>();
  const checks = localChecks(caseId, current, invalidate);
  const removed = new Map<string, number>();
  let revision = 0;
  let closed = false;

  function invalidate(ref: string) {
    const actions = candidates.get(ref)?.disposals;
    if (!actions) return;
    for (const revoke of [...actions]) {
      actions.delete(revoke);
      try { revoke(); } catch { /* keep invalidating the rest */ }
    }
  }

  function remove(ref: string) {
    const candidate = candidates.get(ref);
    if (candidate) removed.set(JSON.stringify(candidate.row.key), ++revision);
    checks.forget(ref);
    invalidate(ref);
    candidates.delete(ref);
  }

  function withdraw(site: Site) {
    const authority = sources.get(site);
    if (!authority) return;
    sources.delete(site);
    clearTimeout(authority.timer);
    authority.clues.clear();
    retire(authority.grant);
    for (const [ref, candidate] of candidates) if (candidate.authority === authority) remove(ref);
    checks.removeSite(site);
  }

  function live(site: Site) {
    const authority = sources.get(site);
    if (!authority || closed) return;
    let ctx: Context | undefined;
    try { ctx = read(site); } catch { /* authority lost */ }
    if (validContext(ctx, site, record) && sameContext(ctx, authority.context)) return authority;
    withdraw(site);
  }

  function current(ref: string) {
    const candidate = candidates.get(ref);
    if (candidate && candidate.authority === live(candidate.row.key[1] as Site)) return candidate.row;
  }

  function rows() {
    return [...candidates.keys()].flatMap(ref => current(ref) ?? []);
  }

  function authorize(site: Site, choice: Consent) {
    withdraw(site);
    if (closed || choice?.lookup !== true || (choice.scope !== "TARGETS" && choice.scope !== "LIST") ||
        (choice.scope === "LIST" && choice.explore !== true)) return [];
    let ctx: Context | undefined;
    try { ctx = read(site); } catch { return []; }
    if (!validContext(ctx, site, record)) return [];
    const clues = new Map<string, Clue>();
    for (const clue of record.clues) if (clue.site === site) clues.set(crypto.randomUUID(), clue);
    if (!clues.size && choice.scope !== "LIST") return [];
    const grant = issueGrant({ caseId, sites: [site], grant: crypto.randomUUID(), consents: { lookup: true },
      purposes: ["PUBLIC", "ACCOUNT"], account: ctx.account, session: ctx.session });
    if (!grant.active) return [];
    const timer = setTimeout(() => withdraw(site), Math.min(2_147_483_647, ctx.expires - Date.now()));
    (timer as unknown as { unref?: () => void }).unref?.();
    sources.set(site, { grant, context: { ...ctx }, scope: choice.scope, clues, timer });
    return [...clues].map(([clueRef, clue]) => ({ clueRef, site, clue: clue.clue }));
  }

  function plan(proposal: unknown, budget: Budget) {
    if (closed || !isPlainRecord(proposal) ||
        Object.keys(proposal).some(key => !["site", "clue", "type", "clueRef"].includes(key))) return invalid;
    const { site, type, clue, clueRef } = proposal;
    if (!isHarmType(type) || !record.eligible.types.includes(type) ||
        (site !== "SOCIAL" && site !== "VIDEO") || (clue !== "URL" && clue !== "ACCOUNT")) return invalid;
    const authority = live(site);
    if (!authority) return invalid;
    if (clueRef === undefined && authority.clues.size !== 1) return invalid;
    const matches = [...authority.clues].filter(([id, value]) =>
      value.clue === clue && (clueRef === undefined || id === clueRef));
    if (matches.length !== 1) return invalid;
    const [[id, target]] = matches;
    const allowance = checkBudget({ ...budget, remoteStep: true });
    if (!("allowed" in allowance)) return { ...allowance, calls: 0 as const };
    const { grant, context } = authority;
    const delegate = context.origin + "/" + site;
    const decision = nextAction({ start: "Intake", agent: "Planner", instructions: "Choose one confirmed clue",
      message: "", ready: true, browser: true, allowed: [delegate], budgetAllowed: allowance.allowed,
      modelAnswer: { delegate, clue }, chain: budget.chain });
    if (!("delegate" in decision) || decision.delegate !== delegate || decision.clue !== clue) return invalid;
    const result = planNextAction({ ...target, caseId, sites: grant.sites, available: [site], active: grant.active,
      purposes: grant.purposes, remaining: allowance.remaining });
    if (!("purpose" in result) || (result.purpose === "ACCOUNT" ? !result.alias : !result.service || !result.postId)) {
      return invalid;
    }
    Object.freeze(result);
    plans.set(result, { authority, clueRef: id, revision });
    return result;
  }

  function ticket(plan: PublicPlan) {
    const ticket = plans.get(plan);
    if (ticket && live(plan.site as Site) === ticket.authority &&
        ticket.authority.clues.has(ticket.clueRef)) return ticket;
  }

  /** R08 hands back checked public data, never a proposed target or a predicted version. */
  function receive(plan: PublicPlan, post: PublicPost): Row | undefined {
    const checked = ticket(plan);
    plans.delete(plan);
    if (!checked || post?.site !== plan.site ||
        (plan.purpose === "ACCOUNT" ? post.alias !== plan.alias :
          post.service !== plan.service || post.postId !== plan.postId)) return;
    const location = JSON.stringify([caseId, post.site, post.service, post.postId]);
    if ((removed.get(location) ?? 0) > checked.revision) return;
    const existing = rows().find(row => sameKey(row.key, [caseId, post.site, post.service, post.postId]));
    if (post.public !== true || post.code !== "MATCH") {
      if (existing && (!isVersion(post.version) || post.version >= existing.version)) remove(existing.candidate);
      return;
    }
    const result = dedupCandidate({ caseId, active: true, post, rows: rows(), issued: crypto.randomUUID() });
    if ("state" in result) return;
    const { key, candidate, version } = result;
    if (existing && !result.review) return structuredClone(existing);
    if (existing) remove(existing.candidate);
    const row = { key, candidate, version };
    const { site, service, postId, code, bio, relation, conflict } = post;
    candidates.set(candidate, { row, authority: checked.authority, disposals: new Set(),
      post: { site, service, postId, version, code, public: true, bio, relation, conflict } });
    return structuredClone(row);
  }

  /** Desk event for loss of publication, change or a required remote recheck. A fresh lookup is
   * needed before any further comparison. An older event cannot invalidate a newer version. */
  function unavailable(ref: string, version: number) {
    const row = current(ref);
    if (row && isVersion(version) && version >= row.version) remove(ref);
  }

  function evidence(ref: string) {
    const row = current(ref);
    const statement = record.statement;
    if (!row || !statement || statement.caseId !== caseId || statement.person !== record.person) return hold;
    const { post } = candidates.get(ref)!;
    return checkEvidence({ ...statement, ...row, types: record.eligible.types, site: post.site,
      publication: post, relation: post.relation, conflict: post.conflict });
  }

  function onDiscard(ref: string, version: number, dispose: () => void) {
    if (current(ref)?.version !== version) return dispose();
    candidates.get(ref)!.disposals.add(dispose);
  }

  function request(kind: Kind, choice: Choice) {
    if (!closed) checks.request(kind, choice, [...sources.keys()].filter(site => live(site)));
  }

  function match(proposal: unknown, budget: Budget) {
    if (closed || !isPlainRecord(proposal) || Object.keys(proposal).some(k => !["candidateRef", "kind"].includes(k))) {
      return Promise.resolve(undefined);
    }
    const { candidateRef, kind } = proposal;
    if (!isExactText(candidateRef) || (kind !== "COPY" && kind !== "FACE_PAST")) return Promise.resolve(undefined);
    const decision = nextAction({ start: "Intake", agent: "Planner", instructions: "Check a public candidate",
      message: "", ready: true, browser: true, budgetAllowed: true, allowed: ["Planner"],
      publicRefs: rows().map(row => row.candidate), modelAnswer: { delegate: "Planner", candidateRef } });
    if (!("candidateRef" in decision) || decision.candidateRef !== candidateRef) return Promise.resolve(undefined);
    return checks.run(candidateRef, kind, budget);
  }

  function progress(budget: Budget) {
    const list = rows();
    const result = checks.progress(list, budget);
    const state = !list.length ? "HOLD" : result.state;
    return { ...result, state, types: [...record.eligible.types], investigated: list.length };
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
    const clues = [...sources.keys()].flatMap(site =>
      [...(live(site)?.clues ?? [])].map(([clueRef, clue]) => ({ clueRef, site, clue: clue.clue })));
    return { types: [...record.eligible.types], clues, publicRefs: rows().map(row => row.candidate),
      checks: [...performed.map(({ candidateRef, kind }) => ({ candidateRef, kind, status: "CHECKED" })),
        ...skipped.map(({ candidateRef, kind, reason }) => ({ candidateRef, kind, status: reason }))] };
  }

  function close() {
    closed = true;
    for (const site of sources.keys()) withdraw(site);
    checks.close();
    removed.clear();
    record.statement = undefined;
    record.eligible.clue = undefined;
    record.eligible.types = [];
    record.clues = [];
  }

  return { authorize, plan, receive, unavailable, evidence, onDiscard, request, match, progress, finish, plannerView, withdraw,
    revoke: checks.withdraw, close };
}
