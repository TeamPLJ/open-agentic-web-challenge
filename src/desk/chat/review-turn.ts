import { exact, record } from "../../platform/common.ts";
import { procedureRule, type Procedure } from "./procedure.ts";
import { safeReply } from "./reply-safety.ts";

import { editFrom, type Edit } from "./turn.ts";

// A result is a list of references to indivisible label/value pairs. The
// model chooses relevance and ordering, never the values or their units.
export type SiteResult = {
  site:"Weave"|"Frame"; known?:number; checked:number; possible:number; held:number; unchecked?:number;
  photo?:"unavailable"|"expired"|"active"|"excluded"|"withdrawn"; reasons?:string[];
  moreUnknown?:boolean; earlier?:boolean; representativeOnly?:boolean;
};
export type Counts = {
  checked:number; possible:number; held:number; representativeOnly:boolean; reasons?:string[];
  receiptConfirmed?:boolean; revision?:number|string; sites?:SiteResult[];
};
export function resultStep(step?:string) {
  return step==="matches" || step==="change" || step==="connect" || step==="waiting" || step==="progress" || step==="paused" ||
    step==="resume" || step==="limit" || step==="plan" ||
    step==="prepare" || step==="approval" || step==="delivery";
}
export const counts = ["checked", "possible", "held"] as const;
export function renderCounts(keys: unknown, data?: Counts, complete=false) {
  if (!data || !Array.isArray(keys) || !keys.length || new Set(keys).size !== keys.length ||
      !keys.every(k => counts.includes(k)) || (complete && keys.length !== counts.length) ||
      !counts.every(k => Number.isSafeInteger(data[k]) && data[k]>=0)) return;
  const labels = { checked:"Checked", possible:"Possible matches", held:"On hold" };
  return (keys as (keyof typeof labels)[]).map(k=>labels[k]+": "+data[k]).join(" · ")+".";
}

const reasonLabels = {
  PHOTO_UNAVAILABLE:"Photo access is unavailable", PHOTO_EXPIRED:"Photo access expired",
  LIST_REJECTED:"A new public list scan requires permission", PAUSED:"Investigation paused",
  LIST_ONLY:"Locations without verified details", UNRESOLVED:"Unresolved local checks", LIMIT:"Investigation limit",
  BUDGET:"Allowance exhausted", LIST_PENDING:"Listing incomplete", DENIED:"Access denied",
  NO_SESSION:"No active session", SESSION_LOST:"Session ended", WITHDRAWN:"Permission withdrawn",
  CHANGED:"Public information changed", LOOKUP_FAILED:"Lookup failed", UNKNOWN:"Reason unknown",
  PENDING:"Pending lookup", EMPTY:"No public results", UNSUPPORTED:"Unsupported lookup"
};
export function countScope(data?:Counts) {
  const sites=data?.sites;
  if (!sites?.length) return "";
  if (sites.some(row=>row.earlier)) return "Case total including earlier checks — ";
  return sites.length===1 ? sites[0].site+" — " : "Both sites — ";
}
export function resultContext(data?:Counts) {
  if (!data) return;
  const valid=(n:unknown):n is number=>typeof n==="number" && Number.isSafeInteger(n) && n>=0;
  const clean=(row: Pick<Counts,"checked"|"possible"|"held"|"reasons">)=>{
    const {checked,possible,held}=row;
    if (!valid(checked) || !valid(possible) || !valid(held)) return;
    const reasons=row.reasons?.filter(r=>typeof r==="string" && Object.hasOwn(reasonLabels,r));
    return {checked,possible,held,...(reasons?.length && {reasons})};
  };
  const base=clean(data);
  if (!base) return;
  // Keep local identities, permission generations, post IDs and revisions out of the model.
  const sites=data.sites?.flatMap(row=>{
    const values=clean(row);
    const {site,photo,known,unchecked,moreUnknown,earlier,representativeOnly}=row;
    if (!values || (site!=="Weave" && site!=="Frame")) return [];
    return [{site,...values,...(valid(known) && {known}),...(valid(unchecked) && {unchecked}),
      ...(typeof photo==="string" && ["unavailable","expired","active","excluded","withdrawn"].includes(photo) && {photo}),
      ...(typeof moreUnknown==="boolean" && {moreUnknown}),...(earlier===true && {earlier}),
      ...(representativeOnly===true && {representativeOnly})}];
  });
  const reasons=[...new Set([...(base.reasons??[]),...sites?.flatMap(s=>s.reasons??[])??[]])];
  return {...base,representativeOnly:data.representativeOnly===true,...(sites?.length && {sites}),...(reasons.length && {reasons})};
}

// Render only labels from the same public evidence. Never use words in a
// message to select an action, infer a reason or determine a site.
export function displayDiscussion(reply:string,data?:Counts) {
  const known=resultContext(data)?.reasons;
  return reply.replace(/\b[A-Z][A-Z_]+\b/g,key=>{
    if (!Object.hasOwn(reasonLabels,key) || !key.includes("_") && key!=="UNRESOLVED") return key;
    if (!known?.includes(key)) return "an unverified reason";
    if (key==="LIST_ONLY") return "“location known, details unverified”";
    if (key==="UNRESOLVED") return "“inconclusive local check”";
    return reasonLabels[key as keyof typeof reasonLabels].toLowerCase();
  });
}

function siteStatus(data?:Counts,heldShown=false) {
  return resultContext(data)?.sites?.flatMap(row=>{
    const details:string[]=[];
    if (row.unchecked) details.push(row.unchecked+" unchecked");
    if (row.held && !heldShown) details.push(row.held+" on hold");
    if (row.photo && row.photo!=="active") details.push("photo access "+row.photo);
    if (row.moreUnknown) details.push("the total is still unknown");
    return details.length ? [row.site+(row.earlier?" (previous checks)":"")+" — "+details.join(", ")+"."] : [];
  }) ?? [];
}

// The user owns the statement. Only the active version can accept it.
export function reviewTurn(step:"change"|"matches", input:unknown, options?:readonly Edit[], data?:Counts, status?:{rule:string;delivery:boolean;receiptConfirmed?:boolean}) {
  if (!record(input)) return;
  // Open only an offered correction. The existing UI owns confirmation
  // and the new answer. Neither can come from a post statement or prose.
  if (typeof input.edit==="string" && input.edit.startsWith("edit:") &&
      ((exact(input,["fields","edit"]) && Array.isArray(input.fields) && !input.fields.length) ||
       (exact(input,["reply","edit"]) && safeReply(input.reply)))) {
    const reply="Review the earlier answer before making a correction.";
    const edit=editFrom({reply,edit:input.edit},options);
    if (edit) return {reply,edit};
    return;
  }
  let choice=input;
  // A model may select a site's public counters, never supply the values.
  // Project before resolving both counts and reasons. A missing, stale or
  // ambiguous row must not silently substitute the totals for both sites.
  const scoped="site" in input;
  if (scoped) {
    const {site,...request}=choice;
    if (step!=="matches" || (site!=="Weave" && site!=="Frame") ||
        Object.keys(request).some(k=>!["fields","status","reasons"].includes(k))) return;
    const rows=resultContext(data)?.sites?.filter(r=>r.site===site);
    if (rows?.length!==1 || rows[0].earlier) return;
    const row=rows[0];
    data={...row,representativeOnly:!!row.representativeOnly || (site==="Frame" && !!data?.representativeOnly),
      sites:[row]};
    choice=request;
  }
  if (step==="matches" || "fields" in choice) {
    const planEdit="edit" in choice && typeof choice.edit==="string" &&
      (choice.edit.startsWith("exclude:") || choice.edit.startsWith("include:")) ? choice.edit : undefined;
    if (!("fields" in choice) || !Array.isArray(choice.fields)) return;
    // During a factual question, allow only a standalone proposal to
    // open a confirmation for a hold or withdrawal, never an answer.
    const confirmOnly = choice.fields.length === 0 && exact(choice, ["fields","edit"]) &&
      (choice.edit === "withdraw:Frame" || choice.edit === "withdraw:Weave" || choice.edit === "hold");
    if (step==="change" && "edit" in choice && !planEdit && !confirmOnly) return;
    // A follow-up may repeat the stage identifier but cannot supply controls.
    if (exact(choice, ["question","actions","fields"])) {
      if (choice.question!=="matches" ||
          !Array.isArray(choice.actions) || choice.actions.length) return;
    } else if (Object.keys(choice).some(k=>!["fields","edit","reasons","status"].includes(k))) return;
    const selected = "reasons" in choice ? choice.reasons : [];
    if (!Array.isArray(selected) || new Set(selected).size!==selected.length ||
        !selected.every(k=>resultContext(data)?.reasons?.includes(k))) return;
    const title=choice.fields.length ? renderCounts(choice.fields,data) : "";
    if (title===undefined) return;
    const notes:string[]=[];
    const sites=resultContext(data)?.sites;
    const label=countScope(data);
    if (title) notes.push(label+title);
    if (planEdit) {
      const site=planEdit.split(":")[1];
      notes.push(planEdit.startsWith("exclude:") ?
        site+" is out of this search. Its existing connection permission stays in place." :
        site+" is back in the plan. Connect it before checking it.");
    }
    if (choice.fields.includes("held") && data?.held && !resultContext(data)?.reasons?.includes("UNRESOLVED"))
      notes.push("The summary has no verified reason for the holds.");
    if (choice.fields.includes("possible") && data?.possible)
      notes.push("A possible match does not establish harm.");
    if (data?.representativeOnly && title) notes.push("Frame covers representative images only."+
      (sites?.length ? " Video footage remains unchecked." : ""));
    for (const key of selected) {
      const affected=resultContext(data)?.sites?.filter(site=>site.reasons?.includes(key)).map(site=>site.site);
      const label=affected?.length ? affected.join(" and ")+" — " : key==="UNRESOLVED" ? "Local checks: " : "Unchecked: ";
      notes.push(label+reasonLabels[key as keyof typeof reasonLabels]);
    }
    if (selected.length>1) notes.push("Reasons may overlap.");
    if ("edit" in choice && typeof choice.edit==="string" && choice.edit.startsWith("draft:"))
      notes.push("Draft preparation requires separate site permission.");
    if ("edit" in choice && typeof choice.edit==="string" && choice.edit.startsWith("withdraw:"))
      notes.push("Withdrawal requires your confirmation.");
    if ("status" in choice) {
      if (!status || choice.status!==true) return;
      if (step==="matches" && (!status.delivery || scoped)) {
        notes.push(...siteStatus(data,scoped && choice.fields.includes("held")));
        if (!notes.length) notes.push(data ? label+(renderCounts(counts,data) || "Check the current investigation details.") :
          "Investigation results are unavailable.");
      } else if (!status.delivery) notes.push(status.rule);
      if (!scoped && (status.receiptConfirmed ?? data?.receiptConfirmed))
        notes.push("A receipt is confirmed for a report in this case. It does not establish delivery of every report or removal of any post. Check its original number below.");
      else if (!scoped && (status.delivery || status.receiptConfirmed===false))
        notes.push("I cannot verify a receipt from this information. Check the original request before sending again.");
    }
    // The visitor can request a control without also asking for a count
    // or receipt. Describe the proposal, never claim that it succeeded.
    const controls = {
      "restartList:Weave":"Use the Weave list scan button to confirm restarting from the first page.",
      "restartList:Frame":"Use the Frame list scan button to confirm restarting from the first page.",
      "renewPhoto:Weave":"Review photo access for Weave before continuing.",
      "renewPhoto:Frame":"Review photo access for Frame before continuing.",
      pause:"Pause requested for the current investigation.",
      resume:"Use the resume control to confirm continuing with the remaining allowance.",
      end:"Use the end control to confirm stopping the investigation.",
      results:"Review the available investigation results.",
      revisit:"Review the held questions for this case.",
      hold:"Use the hold control to confirm leaving this item unresolved."
    };
    if (typeof choice.edit==="string" && Object.hasOwn(controls,choice.edit))
      notes.push(controls[choice.edit as keyof typeof controls]);
    const reply=notes.join("\n");
    const edit="edit" in choice ? editFrom({reply,edit:choice.edit},options) : undefined;
    if ("edit" in choice && !edit || !reply) return;
    return {reply,...(edit && {edit})};
  }
  if (!("reply" in choice) || !safeReply(choice.reply)) return;
  const reply=choice.reply;
  const edit="edit" in choice ? editFrom({reply,edit:choice.edit},options) : undefined;
  if ("edit" in choice && !edit) return;
  const kind="kind" in choice ? choice.kind : undefined;
  if (kind==="statement") return exact(choice,["kind","reply"]) ? {reply,statement:true} : undefined;
  if (edit) {
    if (kind!=="priority" || edit!=="refocus" || !exact(choice,["kind","edit","reply"])) return;
  } else if (!(kind==="discussion" && exact(choice,["kind","reply"])) && !exact(choice,["reply"])) return;
  return {reply,...(edit && {edit})};
}

function hasDraftOption(site:string,options?:readonly Edit[]) {
  return !!options?.some(code=>code==="draft:"+site || code.startsWith("draft:"+site+":"));
}

// A matches reply may echo the count keys that informed its proposed order.
// Validate every extra field against the snapshot, then let the normal
// reference checks, offer and confirmation path run.
export function currentReviewOrder(value:unknown, options?:readonly Edit[], data?:Counts) {
  if (!record(value) || !data?.possible) return;
  const {reviewRefs,reviewSites,fields}=value;
  if (!Array.isArray(reviewRefs) || !reviewRefs.includes(0) ||
      !Array.isArray(fields) || !fields.includes("possible") ||
      !Array.isArray(reviewSites) || !reviewSites.length || new Set(reviewSites).size!==reviewSites.length) return;
  const scoped="site" in value;
  if (scoped) {
    // A counter selector may repeat the first of two available sites.
    // Keep prior IDs intact for selectReview to check against the originals.
    if (!exact(value,["site","fields","reviewSites","reviewRefs"]) || value.site!==reviewSites[0] ||
        reviewSites.length!==2 || data.sites?.length!==2) return;
  } else {
    const keys=["kind","reply","reviewSites","reviewRefs","fields"];
    if ("reasons" in value) keys.push("reasons");
    if (!exact(value,keys) || value.kind!=="discussion" || !safeReply(value.reply) || reviewRefs.length!==1) return;
  }
  const sites=resultContext(data)?.sites;
  // A photo renewal is for further image reads. Existing post matches may
  // still have an active review control in the current site session.
  if (!reviewSites.every(site=>sites?.some(row=>row.site===site && row.possible>0 &&
      !row.earlier && (!row.photo || row.photo==="active" ||
        (row.photo==="expired" && hasDraftOption(row.site,options)))))) return;
  if (scoped && !reviewSites.every(site=>hasDraftOption(site,options))) return;
  const evidence=scoped ? {fields,site:value.site} : "reasons" in value ? {fields,reasons:value.reasons} : {fields};
  if (!reviewTurn("matches",evidence,undefined,data)) return;
  // Discard all generated prose. reviewOffer still checks membership and
  // uniqueness, owns the displayed text, and does not start a draft.
  return {reviewSites,reviewRefs};
}

// A review offer cannot run an edit. In legacy mixed output the question
// takes precedence over the proposed first site. Let the visitor choose.
export function reviewOffer(choice:Record<string,unknown>,options?:readonly Edit[],data?:Counts) {
  // A conversational acknowledgement can accompany an ordered proposal.
  // Discard only that exact envelope. Desk owns the text and all controls.
  if (safeReply(choice.reply) && (choice.kind==="discussion"
    ? exact(choice,["reviewSites","kind","reply"]) : exact(choice,["reviewSites","reply"]))) {
    choice={reviewSites:choice.reviewSites};
  }
  const {reviewSites,question,kind,fields,status,edit}=choice;
  if (Object.keys(choice).some(k=>!["kind","fields","status","edit","question","reviewSites"].includes(k)) ||
      (kind!==undefined && kind!=="verified") || (status!==undefined && status!==true) ||
      (question!==undefined && (!safeReply(question) || procedureRule(question.trim().toLowerCase() as Procedure))) ||
      (fields!==undefined && !(Array.isArray(fields) && (!fields.length || renderCounts(fields,data))))) return;
  const available=(site:unknown):site is "Weave"|"Frame"=>
    (site==="Weave" || site==="Frame") && (hasDraftOption(site,options) ||
      !!data?.sites?.some(row=>row.site===site && !row.earlier && row.possible>0));
  if (reviewSites!==undefined) {
    if (edit!==undefined || !Array.isArray(reviewSites) || !reviewSites.length ||
        new Set(reviewSites).size!==reviewSites.length || !reviewSites.every(available)) return;
    return {reviewSites,reply:question ??
      `I suggest reviewing ${reviewSites.join(" first, then ")}. Each site needs separate permission to prepare drafts.`};
  }
  if (!question || typeof edit!=="string" || !/^draft:(Weave|Frame)(:(SYNTHETIC|NCII))?$/.test(edit) ||
      !available(edit.split(":")[1])) return;
  return {reviewSites:[],reply:question};
}
