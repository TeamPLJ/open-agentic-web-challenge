import { changeHint } from "./change-help.ts";
import type { HarmType } from "../../eligibility/check-eligibility.ts";
import { stampSeconds } from "../../../platform/draft/index.ts";
import { confirmedChange } from "../../../change-description.ts";
import { paidLabel } from "../review-request.ts";

// The approval shown ahead of any model question belongs to the active review.
export function pendingApproval(area: ParentNode, site?: string) {
  return area.querySelector(site === "SOCIAL" || site === "VIDEO"
    ? 'article[data-site="' + site + '"] .approve-report' : ".approve-report");
}

// The caller routes free-form intent. Here only the form's own data contract applies.
export function draftText(field: string, raw: string, confirmed?:string) {
  const value = raw.trim();
  if (field === "timeRange") return stampSeconds(value) === null ? undefined : value;
  if (field === "change" && confirmedChange(value,confirmed)) return value;
  if (field === "description" && value) return value;
}

type PublicContext = {
  service: string;
  title?: string;
  body?: string;
  caption?: string;
  tag?: string;
  sponsored?: boolean;
};

export type ReviewItem = {
  ref: string;
  version: number;
  revision?: string;
  target?: string;
  post: PublicContext;
  matchedCopy: boolean;
  followUp?: boolean;
};

import type { Disposition, ReviewPlan } from "../case-model.ts";

type PublicFact = import("../case-model.ts").Group;

// Only this projection may be proposed to a permitted planner. The reference
// addresses a question group for this turn, never a post or an executable action.
export type Proposal = {
  refocus?: (confirmReview:()=>boolean)=>boolean;
  finishAway?: Proposal["apply"];
  facts: readonly PublicFact[];
  apply: (ref: string, order?: readonly HarmType[], grant?:AbortSignal, plan?:ReviewPlan, question?:string) => boolean;
};

export const postQuestions = new WeakMap<HTMLTextAreaElement, {
  text: string;
  postQuestion?: string;
  proposal?: Proposal;
  current: () => boolean;
}>();

function context(item: ReviewItem) {
  const { post } = item;
  if (post.service !== "PHOTO" && post.service !== "VIDEO") return;
  // 'tag' is a discrete platform label. Do not infer an ad from prose.
  const paid=paidLabel(post);
  const excerpts = [post.title, post.caption, post.body]
    .filter((value): value is string => typeof value === "string" && !!value.trim())
    .map(value => value.trim().slice(0, 180));
  const hasContext=excerpts.some(value=>/[\p{L}\p{N}]/u.test(value));
  if (typeof post.tag==="string" && post.tag.trim()) excerpts.push(post.tag.trim().slice(0,180));
  const text = [...new Set(excerpts)].map(value => "“" + value + "”").join(" · ");
  const fact = { service: post.service, advertised:paid===true, hasContext,
    ...(paid===undefined && {unknownLabel:true}), ...(item.followUp && {followUp:true}) } as const;
  return {
    item, fact, text,
    key: JSON.stringify([item.ref, item.version]),
    group: JSON.stringify(fact),
  };
}

// This queue only orders questions. D09 still requires a statement per
// version, and D11 alone determines which form answers can be shared.
export function reviewQueue() {
  const held = new Set<string>();
  // Clearing an alteration is a request to revisit that version, even if
  // a different question would now rank first. Bind to the post-edit scope.
  const corrections=new Map<string,string|undefined>();
  const away=new Map<string,string>();
  function correct(ref:string,version:number) {
    const key=JSON.stringify([ref,version]);
    generation++;
    proposals.delete(key);
    corrections.set(key,undefined);
  }
  const proposals = new Map<string,{action:Disposition;group:string;cluster?:number;selected:boolean;question?:string;grant?:AbortSignal}>();
  function disposition(ref:string, version:number) {
    const entry=proposals.get(JSON.stringify([ref,version]));
    return entry && !entry.grant?.aborted ? entry.action : undefined;
  }
  // Advice stays with the precise versions that were in the selected group.
  // It cannot add evidence or select a reason unavailable on this post.
  const ranked = new Map<string,{order:readonly HarmType[],grant?:AbortSignal}>();
  function suggest(target:string, version:number, available:readonly HarmType[]) {
    const advice=ranked.get(JSON.stringify([target,version]));
    if (advice?.grant?.aborted) return;
    return advice?.order.find(reason=>available.includes(reason) &&
      !(reason==="IMPERSONATION" && target.startsWith("VIDEO/")));
  }
  let preferred = "";
  let preferenceGrant:AbortSignal|undefined;
  let generation = 0;
  function refocus() {
    generation++;
    away.clear();
    corrections.clear();
    ranked.clear();
    proposals.clear();
    preferenceGrant=undefined;
    preferred = "";
  }
  function reset() {
    held.clear();
    refocus();
  }
  function next(items: ReviewItem[], redraw: () => void, guided=false, otherSite: readonly ReviewItem[] = []) {
    const turn = ++generation;
    const rows = items.map(context).filter(row => !!row);
    // The manual form lists equivalent private questions together. Guided review
    // supplies individual anonymous rows for the model to rank and group.
    const pending = rows.filter(row => !held.has(row.key));
    const groups = new Map<string, typeof pending[number]>();
    // Equally informative questions receive the same recommendation.
    // Break a display tie locally, without leaking any post identifiers
    // or letting delivery order choose a different version to ask about.
    // Navigation alone does not retire the last question. Only the active
    // site's pending rows may enter the proposal or any visitor action.
    const scope=(row:typeof pending[number])=>guided ? JSON.stringify([row.group,row.text,row.item.revision]) : row.group;
    const live = new Map(pending.map(row=>[row.key,scope(row)]));
    away.clear();
    for (const item of otherSite) {
      const row=context(item);
      if (row && !held.has(row.key)) {
        live.set(row.key,scope(row));
        away.set(row.key,scope(row));
      }
    }
    for (const [key,bound] of corrections) {
      const current=live.get(key);
      if (!current || (bound!==undefined && bound!==current)) corrections.delete(key);
      else if (bound===undefined) corrections.set(key,current);
    }
    for (const [key,p] of proposals) if (p.grant?.aborted || live.get(key)!==p.group) {
      proposals.delete(key);
      if (key===preferred) preferred="";
    }
    const identity = (row: typeof pending[number]) =>
      JSON.stringify([row.item.target ?? "",row.item.version,row.key]);
    for (const row of pending) {
      const option=guided ? row.key : row.group;
      const current=groups.get(option);
      if (!current || identity(row)<identity(current))
        groups.set(option,row);
    }
    if (preferenceGrant?.aborted) preferred="";
    const correction=pending.find(row=>corrections.has(row.key));
    const selected = correction ?? pending.find(row => row.key === preferred) ??
      (guided ? pending.find(row=>proposals.get(row.key)?.selected) : pending[0]);
    if (selected?.key !== preferred && !proposals.has(preferred)) preferred = "";
    const reopen = rows.some(row => held.has(row.key)) ? () => {
      if (turn !== generation) return;
      generation++;
      preferenceGrant=undefined;
      preferred = Array.from(held).reverse().find(key => rows.some(row => row.key === key)) ?? "";
      for (const row of rows) held.delete(row.key);
      redraw();
    } : undefined;
    if (!pending.length) return { reopen };
    const hold = () => {
      if (turn !== generation) return;
      generation++;
      if (!selected) return;
      held.add(selected.key);
      preferred = "";
      redraw();
    };
    let proposal: Proposal | undefined;
    if (groups.size) {
      // Keep the device's comparison-based ordering and render count private.
      const options = Array.from(groups.values()).sort((a,b) => a.group.localeCompare(b.group));
      const facts = Object.freeze(options.map(row =>
        Object.freeze({ ref: crypto.randomUUID(), ...row.fact, ...(guided && row.text && {publicText:row.text}) })));
      const finish=(background:boolean):Proposal["apply"]=>(ref,order,grant,plan,question)=>{
        if (grant?.aborted) return false;
        if (background) {
          // Only a completed model decision can settle off screen. It must
          // still name exactly the same pending versions on the other site.
          if (!guided || !grant || !plan || pending.length!==away.size ||
              pending.some(row=>away.get(row.key)!==scope(row))) return false;
        } else if (generation !== turn) return false;
        const index = facts.findIndex(fact => fact.ref === ref);
        if (!ref && plan?.every(part=>part.action!=="ASK")) {
          if (plan.length!==facts.length) return false;
        } else if (index<0) return false;
        if (plan) {
          const chosen=plan.some(p=>p.action==="ASK");
          if (plan.length!==facts.length || new Set(plan.map(p=>p.choice)).size!==facts.length ||
              plan.some(p=>!Number.isSafeInteger(p.choice) || !facts[p.choice-1] ||
                !["ASK","FACT","GOAL","CONTEXT"].includes(p.action)) ||
              (index<0 ? chosen : !plan.some(p=>p.choice===index+1 &&
                (p.action==="ASK" || (p.action==="FACT" && guided && !!question))))) return false;
        }
        if (!background) generation++;
        else if (pending.some(row=>row.key===preferred)) preferred="";
        for (const row of pending) proposals.delete(row.key);
        if (plan) for (const part of plan) {
          const option=options[part.choice-1];
          for (const row of pending) if (guided ? row===option : row.group===option.group) {
            // A replacement plan supersedes earlier advice even when it offers no new order.
            if (row.item.target) ranked.delete(JSON.stringify([row.item.target,row.item.version]));
            proposals.set(row.key,{action:part.action,cluster:part.group,group:scope(row),grant,
              selected:row===options[index],question:row===options[index] ? question : undefined});
          }
        }
        if (index<0) {
          if (background) return true;
          // A hold recommends no action. Keep the optional private form
          // deterministic without turning its display into a model choice.
          preferenceGrant=grant;
          preferred=guided ? "" : options.reduce((a,b)=>identity(a)<identity(b)?a:b).key;
          redraw();
          return true;
        }
        if (order) for(const row of pending) {
          if ((guided ? row!==options[index] : row.group !== options[index].group) || !row.item.target) continue;
          ranked.set(JSON.stringify([row.item.target,row.item.version]),{order:[...order],grant});
        }
        if (!background) {
          preferenceGrant=grant;
          preferred = options[index].key;
          redraw();
        }
        return true;
      };
      proposal = {facts,apply:finish(false),finishAway:finish(true)};
    }
    if (!selected) {
      const open = (ref:string) => {
        const row=pending.find(r=>r.item.ref===ref);
        if (!row || generation!==turn) return;
        preferred=row.key;
        preferenceGrant=undefined;
        redraw();
      };
      return {proposal,reopen,open};
    }
    const questionGroup = (row:typeof pending[number]) => {
      const advice=proposals.get(row.key);
      if (advice && advice.action!=="ASK" && advice.action!=="FACT") return;
      return guided ? advice?.cluster : row.group;
    };
    const group=questionGroup(selected);
    const similar = group===undefined ? 0 : pending.filter(row =>
      questionGroup(row)===group && (guided || row.item.matchedCopy===selected.item.matchedCopy)).length;
    // Keep the model's question separate from the caption, identifiers,
    // local notices and the visitor's own form entry.
    const postQuestion = proposals.get(selected.key)?.question;
    const text = [
      similar > 1 ? (guided ? "Model review group · " : "Similar public features · ") + similar + " posts. Each needs its own confirmation." : "",
      selected.fact.advertised ? "The site marks this as a paid partnership." : "",
      selected.text && "Public post · " + selected.text,
      postQuestion ?? changeHint,
      "Only confirm facts about this version. Chat text goes to your AI provider. To keep an answer local, choose Edit on device. If unsure, leave it on hold.",
    ].filter(Boolean).join(" ");
    return { selected: selected.item, text, postQuestion, hold, reopen, proposal, correcting:!!correction };
  }
  return { next, reset, refocus, correct, suggest, disposition, deferred:(ref:string, version:number)=>held.has(JSON.stringify([ref,version])) };
}
