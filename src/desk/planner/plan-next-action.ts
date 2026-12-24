import { checkBudget, type BudgetInput } from "../../runtime/engine/check-budget.ts";
import { isPostId, isSiteService, isVersion, sameKey } from "../candidates/dedup-candidate.ts";
import { nextPublicPage } from "../../runtime/engine/next-action.ts";
import { pageRequest, pageTool } from "../../platform/public-page.ts";
import type { Grant } from "../grants/issue-grant.ts";

/** The page position comes from tab state only. It cannot replace an ACCOUNT, URL or PAST clue. */
export function planPage(site: string, scope: string, grant: Grant, delegate: string,
  cursor: string | null, limit: number, budget: BudgetInput, allowed: readonly string[] = [delegate]) {
  const args = { cursor, limit };
  if (!pageRequest(args) || !grant.purposes.includes("PUBLIC") || grant.sites.length !== 1 ||
      !grant.sites.includes(site) || !budget.remoteStep || budget.restored || budget.chain.at(-1) !== delegate) return;
  const result = checkBudget(budget);
  const decision = nextPublicPage(scope, grant.active, delegate, allowed, budget.chain.slice(0, -1), "allowed" in result);
  if ("action" in decision && decision.action === pageTool) return Object.freeze(args);
}

/** What D06 receives. Optional fields are passed on only when they are present. */
export interface PlanInput {
  site: string;
  active: boolean;
  sites: string[];
  available: string[];
  clue: string;
  purposes: string[];
  remaining: number;
  alias?: string;
  service?: string;
  postId?: string;
  /** K02 computes it; D06 only reads it, and only for a PAST clue. */
  ready?: boolean;
  caseId?: string;
  candidateRef?: string;
  candidates?: Candidate[];
  /** Desk only. Never supplied by a model or carried in a platform plan. */
  localBudget?: Omit<BudgetInput, "remoteStep">;
}

/** An already looked-up target. `key` is [caseId, site, service, postId]. */
export interface Candidate {
  candidate: string;
  key: string[];
  version?: number;
}

/** A public lookup delegates the method. Only a local past match names an action. */
export type Plan = { site: string; remaining: number } & (
  | { purpose: "ACCOUNT"; alias?: string }
  | { purpose: "PUBLIC"; service?: string; postId?: string }
  | { action: "match_past" }
);

/** Why no action was planned. */
export interface Stop {
  state: "OVER_BUDGET" | "REPLAN";
}

/** The purpose each clue needs. R08 checks it again right before the call. */
const PURPOSE_FOR_CLUE: Record<string, string> = { ACCOUNT: "ACCOUNT", URL: "PUBLIC", PAST: "FACE_PAST" };

function isStringList(value: unknown): boolean {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function isOptionalString(value: unknown): boolean {
  return value === undefined || typeof value === "string";
}

/** The input comes from other modules at run time, so its types are not taken on trust. */
function isWellFormed(input: Readonly<PlanInput>): boolean {
  return (
    typeof input === "object" &&
    input !== null &&
    typeof input.site === "string" &&
    typeof input.active === "boolean" &&
    isStringList(input.sites) &&
    isStringList(input.available) &&
    typeof input.clue === "string" &&
    isStringList(input.purposes) &&
    Number.isInteger(input.remaining) &&
    [input.alias, input.service, input.postId, input.caseId, input.candidateRef].every(isOptionalString)
  );
}

/** The target behind `candidateRef`, only if it belongs to this case and site. */
function findTarget(input: Readonly<PlanInput>): { service: string; postId: string } | undefined {
  const candidates: unknown = input.candidates;
  if (!Array.isArray(candidates)) return undefined;
  const matches = candidates.filter((item) => item?.candidate === input.candidateRef);
  if (matches.length !== 1 || !input.candidateRef?.trim()) return undefined;
  const [found] = matches;
  const key: unknown = found?.key;
  if (!isStringList(key) || (key as string[]).length !== 4) return undefined;
  const [caseId, site, service, postId] = key as string[];
  if (!caseId || caseId !== input.caseId || site !== input.site || !isSiteService(site, service) ||
    !isPostId(postId)) return undefined;
  // A public lookup can obtain the version. A local match has to know it already.
  if ((input.clue === "PAST" || found.version !== undefined) && !isVersion(found.version)) return undefined;
  if (candidates.some((other) => other !== found && Array.isArray(other?.key) && sameKey(key as string[], other.key))) {
    return undefined;
  }
  return { service, postId };
}

/**
 * Plans one investigation without making a call or spending the budget.
 * An incomplete target must be resolved before asking a platform to propose a tool.
 */
export function planNextAction(input: Readonly<PlanInput>): Plan | Stop {
  if (!isWellFormed(input)) return { state: "REPLAN" };
  const { site, remaining } = input;
  if (input.localBudget !== undefined) {
    if (input.clue !== "PAST" || remaining !== 0 || !input.candidateRef || input.localBudget?.restored !== false) {
      return { state: "REPLAN" };
    }
    const budget = checkBudget({ ...input.localBudget, remoteStep: false });
    if (!("allowed" in budget)) return { state: budget.state === "OVER_BUDGET" ? "OVER_BUDGET" : "REPLAN" };
  } else if (remaining <= 0) return { state: "OVER_BUDGET" };
  if (input.active !== true) return { state: "REPLAN" };
  if (!input.sites.includes(site) || !input.available.includes(site)) return { state: "REPLAN" };
  let { service, postId } = input;
  if (input.candidateRef !== undefined) {
    const target = findTarget(input);
    if (target === undefined) return { state: "REPLAN" };
    ({ service, postId } = target);
  }
  if (!input.purposes.includes(PURPOSE_FOR_CLUE[input.clue])) return { state: "REPLAN" };
  if (input.clue === "PAST") {
    // The match ref comes from the prepared material, never from this plan.
    return input.ready === true ? { site, action: "match_past", remaining } : { state: "REPLAN" };
  }
  if (input.clue === "URL") {
    return {
      site,
      purpose: "PUBLIC",
      remaining,
      ...(service !== undefined && { service }),
      ...(postId !== undefined && { postId }),
    };
  }
  return { site, purpose: "ACCOUNT", remaining, ...(input.alias !== undefined && { alias: input.alias }) };
}
