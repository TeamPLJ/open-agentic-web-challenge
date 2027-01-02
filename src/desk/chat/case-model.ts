import { investigationEnvelope, reviewEnvelope, questionEnvelope } from "./response.ts";
import { safeReviewReply } from "./reply-safety.ts";
import { relationInput, validateRelations, type Relation } from "./material-review.ts";
import { suggestedTypes } from "./suggestions.ts";
import { exact, record, validAlias, validId, validSite } from "../../platform/common.ts";
import type { Propose } from "../executor/bound-read.ts";
import type { DeskNetwork } from "../executor/desk-network.ts";
import { siteOrigin, type createPublicLookup, type ReadOutcome, type ReadHistory, type ReviewDecision } from "../executor/public-lookup.ts";
import type { ChatSession, ReviewRequest } from "./types.ts";

export type Group = Readonly<{
  ref: string;
  service: "PHOTO" | "VIDEO";
  advertised: boolean;
  unknownLabel?: boolean;
  hasContext: boolean;
  followUp?: boolean;
  publicText?: string;
}>;

export type Disposition = "ASK" | "CONTEXT" | "GOAL" | "FACT";
export type ReviewPlan = readonly {choice:number; action:Disposition; group?:number; checkContext?:true}[];

function canClarify(target:Group) {
  return target.hasContext && !target.followUp && !!target.publicText && /[\p{L}\p{N}]/u.test(target.publicText);
}

// A substring is not evidence of a scope decision. A complete quotation
// still expresses a model's judgment, never a confirmed visitor exclusion.
// When the only original also sets an order, let Planner check the context.
function quotedExclusion(request:ReviewRequest, quote:unknown) {
  if (typeof quote!=="string" || request.first && request.length===1) return false;
  const sentence=quote.trim().replace(/[.!?。！？]+$/u,"").trim();
  return request.some(original=>original.split(/[.!?。！？\n]+/u).some(part=>part.trim()===sentence));
}

// A choice names an anonymous group in this turn. Each usable group
// needs an explicit disposition, even if no question is recommended.
function plannedReview(raw:unknown, options:readonly Group[], request?:ReviewRequest) {
  const withOrder=exact(raw,["plan","order"]);
  if (!withOrder && !exact(raw,["plan"])) throw invalid();
  if (!Array.isArray(raw.plan) || raw.plan.length!==options.length) throw invalid();
  const ids=new Set<number>();
  const ranked:ReviewPlan=raw.plan.map(entry=>{
    if (!record(entry)) throw invalid();
    const {restriction,...item}=entry;
    if (!exact(item,["choice","action"]) && !exact(item,["choice","action","group"])) throw invalid();
    const group=item.group;
    if ("group" in item && (typeof group!=="number" || !Number.isSafeInteger(group) || group<1)) throw invalid();
    const {choice,action}=item;
    if (typeof choice!=="number" || !Number.isSafeInteger(choice) || choice<1 ||
        choice>options.length || ids.has(choice)) throw invalid();
    if (action!=="ASK" && action!=="FACT" && action!=="GOAL" && action!=="CONTEXT") throw invalid();
    // A free-form exclusion must point back to a clause of a selected
    // original. Never carry the quoted text into a card, draft or decision.
    if ("restriction" in entry && (action!=="GOAL" || typeof restriction!=="string" ||
        !/[\p{L}\p{N}]/u.test(restriction) || !request?.some(original=>original.includes(restriction)))) throw invalid();
    ids.add(choice);
    const target=options[choice-1];
    // Scope, version, user holds and hard filters were already checked.
    // Reopen an unexplained model hold only for a Planner scope check.
    const reconsider=request && action==="GOAL" && !quotedExclusion(request,restriction) && canClarify(target);
    return {choice,action:reconsider ? "FACT" : action,...(typeof group==="number" && {group})};
  });
  const original=ranked.find(p=>p.action==="ASK");
  const order=withOrder ? suggestedTypes({reply:"review",suggestions:raw.order}) : undefined;
  if (withOrder && (!original || !order)) throw invalid();
  // Do not let a lower-priority question silently remove an eligible
  // preferred post from Planner's options. Preserve the all-context check.
  const preference=request?.first;
  const ordered=orderQuestions(ranked,options,preference);
  const plan=preference && ordered.some(row=>row.action==="ASK" || row.action==="FACT")
    ? ordered.map(row=>row.action==="CONTEXT" && preferredGroup(options[row.choice-1],preference) && canClarify(options[row.choice-1])
      ? {...row,action:"FACT" as const} : row) : ordered;
  const first=plan.find(p=>p.action==="ASK");
  if (!first) {
    const fact=plan.find(row=>row.action==="FACT");
    // Keep the original holds. When no question was proposed, Planner may
    // check whether any shared excerpt warrants a personal clarification.
    if (request && !fact) return {plan:plan.map(row=>row.action==="CONTEXT" && canClarify(options[row.choice-1])
      ? {...row,checkContext:true as const} : row),hold:plan[0].action};
    return {plan,hold:fact?.action ?? plan[0].action};
  }
  // The category advice was specific to the original first ASK.
  return {ref:options[first.choice-1].ref,plan,order:first===original ? order : undefined};
}

function preferredGroup(item:Group, first:ReviewRequest["first"]) {
  return first==="PAID" || first==="UNMARKED" ? !item.unknownLabel && item.advertised===(first==="PAID") :
    item.service===first;
}

function orderQuestions(plan:ReviewPlan, options:readonly Group[], first:ReviewRequest["first"]):ReviewPlan {
  if (!first) return plan;
  const preferred=(row:ReviewPlan[number])=>preferredGroup(options[row.choice-1],first);
  return [...plan.filter(preferred),...plan.filter(row=>!preferred(row))];
}

type Context = ReturnType<ReturnType<typeof createPublicLookup>["view"]>;

const invalid = () => new Error("Unusable model response");

/** JSON.parse alone silently accepts repeated fields. Count object members,
 * not array indices (the intake reply may list several suggestions). */
export function proposal(raw: string): unknown {
  // Unwrap only a single complete block. Never extract a proposal from prose.
  const block = /^\x60{3}(?:json)?[ \t]*\r?\n([\s\S]+)\r?\n\x60{3}$/i.exec(raw.trim());
  if (block) raw = block[1];
  const parsed: unknown = JSON.parse(raw);
  const members = raw.replace(/"(?:[^"\\]|\\.)*"/g, '""').split(":").length - 1;
  let count = 0;
  const pending: unknown[] = [parsed];
  while (pending.length) {
    const item = pending.pop();
    if (!item || typeof item !== "object") continue;
    const array = Array.isArray(item);
    for (const [key, value] of Object.entries(item)) {
      if (!array && key) count++;
      if (value && typeof value === "object") pending.push(value);
    }
  }
  if (members !== count) throw invalid();
  return parsed;
}

/** Only choices assembled locally can become a D06 plan. Private eligibility,
 * account, statement and actual addresses are never part of the planner prompt. */
export function caseModel(network: DeskNetwork, session: Pick<ChatSession, "askForLookup" | "showState" | "publicGoals">,
  redraw: () => void) {
  function planner(op:"chooseDetail"|"chooseClue"|"partnerRead"|"assessReads") {
    return network.plannerInstructions+"\n"+(network.operationInstructions?.("Planner",op) ?? "")+"\nOperation: "+op;
  }
  function normalizer(op:"pickQuestion"|"reviewMaterials"|"bio") {
    return (network.roleInstructions?.("Normalizer") ?? network.plannerInstructions)+"\n"+
      (network.operationInstructions?.("Normalizer",op) ?? "");
  }
  async function ask(instructions: string, data: unknown, signal: AbortSignal) {
    signal.throwIfAborted();
    const result = await session.askForLookup([
      { role: "system", content: instructions + "\nReturn a single JSON value only. Never submit or authorize anything." },
      { role: "user", content: JSON.stringify(data) },
    ], signal);
    signal.throwIfAborted();
    if ("state" in result) {
      session.showState(result);
      redraw();
      throw invalid();
    }
    return proposal(result.reply);
  }

  async function choose(context: Context, signal: AbortSignal) {
    signal.throwIfAborted();
    // Resolve the ordinal against this request's snapshot only. A reply
    // cannot create a delegate or turn a later choice into an earlier one.
    const snapshot = context.clues.map(({site,clue,clueRef})=>({site,clue,clueRef}));
    const choices = snapshot.map(({ site, clue, clueRef }) => ({
      delegate: network.allowedPeers(site, siteOrigin(site))[0], clue, clueRef,
    }));
    if (!choices.length && !context.details?.length) {
      // This is a local queue, never an invitation to invent another source.
      const check = context.checks.find(row => row.status === "PENDING");
      return check ? { candidateRef: check.candidateRef, kind: check.kind } : { finish: true };
    }
    if (choices.some(item => !item.delegate)) throw invalid();
    // A confirmed refusal may precede tools/call. Never treat an unknown
    // transport outcome as a reason to try another site.
    const history = context.history.flatMap(({ site, status, count }) =>
      status === "MATCH" || status === "EMPTY" || status === "CHANGED" || status === "DENIED" ||
      status === "UNSUPPORTED" || status === "LOOKUP_FAILED" ? [{ site, status, count }] : []);
    const tried = context.clues.flatMap(({ clueRef, tried }) => tried.length ? [{ clueRef, sites: tried }] : []);
    // Never rebuild public goals from the user's eligibility answers. Each
    // entry is one current candidate, with no identity or comparison result.
    const goals: string[] = session.publicGoals?.().filter(goal =>
      goal === "IMPERSONATION" || goal === "SYNTHETIC" || goal === "INTIMATE") ?? [];
    const current = new Set(context.publicRefs);
    const evidence = (context.details ?? context.candidates).flatMap(({candidateRef,site}) => {
      if (!current.has(candidateRef) || !validSite(site)) return [];
      const checks = context.checks.filter(row => row.candidateRef === candidateRef).flatMap(({kind,status}) =>
        kind !== "COPY" && kind !== "FACE_PAST" ? [] : [{kind, status:
        status === "CHECKED" || status === "PENDING" || status === "RUNNING" ? status :
        ["HOLD","ERROR","UNKNOWN","CHANGED"].includes(status) ? "HOLD" : "UNAVAILABLE"}]);
      return [{site, checks}];
    });
    if (context.details?.length) {
      const details = context.details.map(({candidateRef,site,type})=>({candidateRef,site,type}));
      if (evidence.length !== details.length) throw invalid();
      const decision = investigationEnvelope(await ask(planner("chooseDetail"),
        {details:evidence,history,goals},signal));
      if (exact(decision,["reply"]) && decision.reply === "hold") return {hold:true};
      if (!exact(decision,["choice"]) || typeof decision.choice !== "number" ||
          !Number.isSafeInteger(decision.choice) || !details[decision.choice-1]) throw invalid();
      return details[decision.choice-1];
    }
    const answer = investigationEnvelope(await ask(planner("chooseClue"),
      { choices, history, ...(goals.length && { goals }), ...(evidence.length && { evidence }), ...(tried.length && { tried }) }, signal));
    if (exact(answer, ["reply"]) && answer.reply === "hold") return { hold: true };
    if (history.length && exact(answer, ["reply"]) && answer.reply === "finish") return { finish: true };
    let i = -1;
    const ranked = exact(answer, ["choice","goal"]);
    if ((ranked || exact(answer, ["choice"])) && typeof answer.choice === "number" && Number.isSafeInteger(answer.choice)) {
      i = answer.choice - 1;
    } else if (exact(answer, ["delegate", "clue", "clueRef"])) {
      // Older providers may still return the complete scoped envelope.
      i = choices.findIndex(item => item.clue === answer.clue && item.clueRef === answer.clueRef &&
        item.delegate === answer.delegate);
    }
    if (i < 0 || i >= snapshot.length) throw invalid();
    const { site, clue, clueRef } = snapshot[i];
    // The public preference never widens D06 eligibility. Older envelopes
    // can omit it. One read still contributes evidence to all eligible harms.
    const eligible = goals.map(goal => context.types.find(type =>
      (type === "NCII" ? "INTIMATE" : type) === goal));
    const publicScope=eligible.filter(t=>t!==undefined);
    let type = publicScope.length===1 ? publicScope[0] : context.types.length===1 ? context.types[0] : undefined;
    if (ranked) {
      const goal = typeof answer.goal === "string" ? goals.indexOf(answer.goal) + 1 : answer.goal;
      if (typeof goal !== "number" || !Number.isSafeInteger(goal) || !eligible[goal-1]) throw invalid();
      type = eligible[goal-1]!;
    }
    if (!type) throw invalid();
    return { site, clue, clueRef, type };
  }

  const propose: Propose = async ({ instructions, target, tools }, signal) => {
    if ("alias" in target ? !exact(target, ["alias"]) || !validAlias(target.alias) :
        !exact(target, ["service", "postId"]) || !["VIDEO", "PROFILE", "PHOTO"].includes(target.service) ||
        !validId(target.postId)) throw invalid();
    const tool = "alias" in target ? "lookup_profile" : "get_post_public";
    if (!tools.includes(tool)) throw invalid();
    // Supply the verified capability and public target, not a prepared answer.
    // selectPublicTool rechecks every field against its own immutable target.
    const answer = await ask(planner("partnerRead")+". Only "+tool+" is available. For unsupported actions return null.",
      { instructions, target }, signal);
    // Accept the previous single-envelope response format only here.
    // selectPublicTool still checks every field against the original grant and target.
    if (exact(answer, ["allowedRead"]) && Array.isArray(answer.allowedRead)) throw invalid();
    return exact(answer, ["allowedRead"]) && exact(answer.allowedRead, ["action", "args"])
      ? answer.allowedRead : answer;
  };

  async function review(outcome: ReadOutcome, signal: AbortSignal, history: ReadHistory = [], overlap: number[][] = []): Promise<ReviewDecision> {
    signal.throwIfAborted();
    const { status, count } = outcome;
    const valid = ({ status, count }: ReadOutcome) => Number.isSafeInteger(count) && (status === "MATCH"
      ? count > 0 : count === 0 && ["EMPTY", "CHANGED", "DENIED", "UNSUPPORTED", "LOOKUP_FAILED"].includes(status));
    if (!valid(outcome) || history.some(row => !validSite(row.site) || !valid(row))) throw invalid();
    if (overlap.length > count || overlap.some(group => group.length < 2 ||
        new Set(group).size !== group.length || group.some(i =>
          !Number.isSafeInteger(i) || history[i-1]?.status !== "MATCH"))) throw invalid();
    if (count && !network.delegate("Planner", "Normalizer")) throw invalid();

    const answer = investigationEnvelope(await ask(planner("assessReads"),
      { status, count, ...(overlap.length && {overlap}), history: history.map(({ site, status, count }) => ({ site, status, count })) }, signal));
    if (exact(answer, ["reply"]) && answer.reply === "hold") return "HOLD";
    if (exact(answer, ["reply"]) && answer.reply === "finish") return "FINISH";
    if (count && exact(answer, ["delegate"]) && answer.delegate === "Normalizer") return "NORMALIZE";
    throw invalid();
  }
  // Only the permitted review may use the original chat request. It stays
  // in the data message, never in the system instructions or site requests.
  async function prioritize(groups: readonly Group[], request: ReviewRequest|string|undefined, signal: AbortSignal,
    coverage: readonly {service:string;state:string}[] = [], complete = false, sharePublicText = false) {
    if (!groups.length || !network.delegate("Planner","Normalizer")) throw invalid();
    const ids = new Set<string>();
    const options = groups.map(({ref, service, advertised, hasContext, followUp,unknownLabel}) => {
      if (!/^[0-9a-f-]{36}$/.test(ref) || ids.has(ref) || !(service==="VIDEO"||service==="PHOTO") ||
          typeof advertised!=="boolean" || typeof hasContext!=="boolean") throw invalid();
      ids.add(ref);
      return {ref,service,advertised,hasContext,...(unknownLabel===true && {unknownLabel:true}),...(followUp===true && {followUp:true})};
    });
    const candidates = coverage.map(({service,state})=>{
      if (!["VIDEO","PROFILE","PHOTO"].includes(service) ||
          !["OCCUPIED","UNVERIFIED","EXCLUDED","HELD","QUESTION","READY","WAITING","UNAVAILABLE"].includes(state)) throw invalid();
      return {service,state};
    });
    // Legacy calls without review permission can pass public labels only.
    const goal = complete && sharePublicText ? request :
      request==="AD" || request==="PHOTO" || request==="VIDEO" ? request : undefined;
    const criteria=complete && sharePublicText && typeof goal!=="string" ? goal ?? [] : undefined;
    // Keep complete coverage by state without presenting the same long list
    // of unrelated, non-selectable rows to the model on each question.
    const counts=new Map<string,{service:string;state:string;count:number}>();
    if (complete) for (const {service,state} of candidates) {
      const key=service+"/"+state;
      const prior=counts.get(key);
      if (prior) prior.count++;
      else counts.set(key,{service,state,count:1});
    }
    const instructions=complete ? network.operationInstructions?.("Normalizer","reviewCandidates") : normalizer("pickQuestion");
    const answer = await ask((instructions ?? network.roleInstructions?.("Normalizer") ?? network.plannerInstructions) +
      "\nOperation: "+(complete?"reviewCandidates":"pickQuestion"),
      complete ? {reviewTargets:options.map(({ref,...facts},i)=>({
        choice:i+1,...facts,...(sharePublicText && groups[i].publicText && {publicText:groups[i].publicText})
      })),referenceOnly:{counts:[...counts.values()]},goal,reviewFirst:criteria?.first,reviewOnly:criteria?.only} :
        {groups:options,goal,...(candidates.length && {candidates})},signal);
    if (complete) return plannedReview(reviewEnvelope(answer),groups,criteria);
    if (groups.length===1 && exact(answer,["reply"]) && answer.reply==="ask") return {ref:options[0].ref};
    if (exact(answer,["reply","reason"]) && answer.reply==="hold" &&
        (answer.reason==="CONTEXT" || answer.reason==="GOAL" || answer.reason==="FACT"))
      return {hold:answer.reason};
    if (exact(answer,["reply"]) && answer.reply==="hold") return;
    if (groups.length===1) throw invalid();
    if (exact(answer,["ref"]) && typeof answer.ref==="string" && ids.has(answer.ref)) return {ref:answer.ref};
    if (!exact(answer,["choice"]) && !exact(answer,["choice","order"])) throw invalid();
    if (typeof answer.choice!=="number" || !Number.isSafeInteger(answer.choice) ||
        answer.choice < 1 || answer.choice > options.length) throw invalid();
    const ref = options[answer.choice-1].ref;
    if (!("order" in answer) || answer.order == null || (Array.isArray(answer.order) && !answer.order.length)) return {ref};
    const order = suggestedTypes({reply:"review",suggestions:answer.order});
    if (!order) throw invalid();
    return {ref,order};
  }
  async function relate(options:readonly Relation[],signal:AbortSignal) {
    if(!network.delegate("Planner","Normalizer"))throw invalid();
    const rows=relationInput(options);
    const response=await ask(normalizer("reviewMaterials")+"\nOperation: reviewMaterials",{rows},signal);
    return validateRelations(response,rows,true);
  }

  async function bio(profile:string,signal:AbortSignal) {
    const role=network.roleInstructions?.("Normalizer");
    if(!role || !profile.includes("[identity]") || !network.delegate("Planner","Normalizer")) throw invalid();
    const answer=await ask(normalizer("bio"),{task:"bio review",profile},signal);
    if (typeof answer==="boolean") return answer;
    // A reason is never evidence, a name, or authorization.
    if (exact(answer,["selfClaim","reason"]) && typeof answer.reason==="string" &&
        typeof answer.selfClaim==="boolean") return answer.selfClaim;
    if (!exact(answer,["selfClaim"]) || typeof answer.selfClaim!=="boolean") throw invalid();
    return answer.selfClaim;
  }
  async function postQuestion(groups:readonly Group[], plan:ReviewPlan, goal:ReviewRequest|string|undefined, signal:AbortSignal) {
    // With a visitor request, bind the question to the ranked version.
    // Planner can decline an all-FACT clarification, never substitute a hold.
    const candidates=plan.filter(row=>row.action==="ASK" || row.action==="FACT" || row.checkContext);
    const criteria=typeof goal==="string" ? undefined : goal;
    const ranked=criteria?.length && !candidates.some(row=>row.checkContext);
    const next=candidates.find(row=>row.action==="ASK") ?? candidates[0];
    // Never downgrade an actionable question just because a preferred post
    // still needs clarification. Offer that question as the sole fallback.
    const earlier=criteria?.first && next?.action==="ASK" && !preferredGroup(groups[next.choice-1],criteria.first)
      ? candidates.find(row=>row.action==="FACT" && preferredGroup(groups[row.choice-1],criteria.first)) : undefined;
    const options=(ranked && next ? (earlier ? [earlier,next] : [next]) : candidates).map(({choice,group,action,checkContext})=>{
      const {service,advertised,unknownLabel,publicText,followUp}=groups[choice-1];
      return {choice,group,action:checkContext ? "FACT" : action,service,advertised,unknownLabel,publicText,followUp};
    });
    if (!options.length || !network.delegate(network.start,"Planner")) throw invalid();
    const answer=questionEnvelope(await ask((network.operationInstructions?.("Planner","postQuestion") ?? network.plannerInstructions)+"\nOperation: postQuestion",
      {requestedFact:"change",questionOptions:options,goal,reviewFirst:criteria?.first,reviewOnly:criteria?.only},signal));
    if (options.every(row=>row.action==="FACT") && exact(answer,["hold"]) && answer.hold===true) return;
    // An explanation carries no choice, authority or text for display.
    const explained=exact(answer,["choice","question","reason"]) && typeof answer.reason==="string" && answer.reason.trim();
    if ((!explained && !exact(answer,["choice","question"])) || !safeReviewReply(answer.question)) throw invalid();
    const picked=options.find(row=>row.choice===answer.choice);
    if (!picked) throw invalid();
    return {ref:groups[picked.choice-1].ref,question:answer.question};
  }
  return { choose, propose, review, prioritize, postQuestion, relate, bio };

}
