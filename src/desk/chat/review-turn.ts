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

function siteStatus(data?:Counts) {
  return resultContext(data)?.sites?.flatMap(row=>{
    const details:string[]=[];
    if (row.unchecked) details.push(row.unchecked+" unchecked");
    if (row.held) details.push(row.held+" on hold");
    if (row.photo && row.photo!=="active") details.push("photo access "+row.photo);
    if (row.moreUnknown) details.push("the total is still unknown");
    return details.length ? [row.site+(row.earlier?" (previous checks)":"")+" — "+details.join(", ")+"."] : [];
  }) ?? [];
}

// The user owns the statement. Only the active version can accept it.
export function reviewTurn(step:"change"|"matches", choice:unknown, options?:readonly Edit[], data?:Counts, status?:{rule:string;delivery:boolean;receiptConfirmed?:boolean}) {
  if (!record(choice)) return;
  if (step==="matches" || "fields" in choice) {
    const planEdit="edit" in choice && typeof choice.edit==="string" &&
      (choice.edit.startsWith("exclude:") || choice.edit.startsWith("include:")) ? choice.edit : undefined;
    if (!("fields" in choice) || !Array.isArray(choice.fields)) return;
    // During a factual question, allow only a standalone proposal to
    // open the site's existing permission confirmation, never an answer.
    const withdraw = choice.fields.length === 0 && exact(choice, ["fields","edit"]) &&
      (choice.edit === "withdraw:Frame" || choice.edit === "withdraw:Weave");
    if (step==="change" && "edit" in choice && !planEdit && !withdraw) return;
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
    if (title) notes.push(title);
    if (planEdit) notes.push(planEdit.startsWith("exclude:") ?
      "Removing a site from this search leaves its existing connection permission in place." :
      "Adding a site to the plan requires a separate connection before checking it.");
    if (choice.fields.includes("held") && data?.held && !data.reasons?.includes("UNRESOLVED"))
      notes.push("The summary has no verified reason for the holds.");
    if (choice.fields.includes("possible") && data?.possible)
      notes.push("A possible match does not establish harm.");
    if (data?.representativeOnly && title) notes.push("Frame covers representative images only.");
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
      if (step==="matches") {
        notes.push(...siteStatus(data));
        if (!notes.length) notes.push(data ? renderCounts(counts,data) || "Check the current investigation details." :
          "Investigation results are unavailable.");
      } else notes.push(status.rule);
      if (status.receiptConfirmed ?? data?.receiptConfirmed)
        notes.push("A receipt is confirmed for a report in this case. Check its original number below.");
      else if (status.delivery || status.receiptConfirmed===false)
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

// A review offer cannot run an edit. In legacy mixed output the question
// takes precedence over the proposed first site. Let the visitor choose.
export function reviewOffer(choice:Record<string,unknown>,options?:readonly Edit[],data?:Counts) {
  const {reviewSites,question,kind,fields,status,edit}=choice;
  if (Object.keys(choice).some(k=>!["kind","fields","status","edit","question","reviewSites"].includes(k)) ||
      (kind!==undefined && kind!=="verified") || (status!==undefined && status!==true) ||
      (question!==undefined && (!safeReply(question) || procedureRule(question.trim().toLowerCase() as Procedure))) ||
      (fields!==undefined && !(Array.isArray(fields) && (!fields.length || renderCounts(fields,data))))) return;
  const available=(site:unknown):site is "Weave"|"Frame"=>
    (site==="Weave" || site==="Frame") && (!!options?.some(code=>code==="draft:"+site || code.startsWith("draft:"+site+":")) ||
      !!data?.sites?.some(row=>row.site===site && !row.earlier && row.possible>0));
  if (reviewSites!==undefined) {
    if (edit!==undefined || !Array.isArray(reviewSites) || !reviewSites.length ||
        new Set(reviewSites).size!==reviewSites.length || !reviewSites.every(available)) return;
    return {reviewSites,reply:question ?? "Review the proposed sites. Preparation needs separate permission."};
  }
  if (!question || typeof edit!=="string" || !/^draft:(Weave|Frame)(:(SYNTHETIC|NCII))?$/.test(edit) ||
      !available(edit.split(":")[1])) return;
  return {reviewSites:[],reply:question};
}
