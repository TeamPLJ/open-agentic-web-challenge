import { exact, record } from "../../platform/common.ts";
import type { StepContext } from "./conversation-plan.ts";
import { safeReply } from "./reply-safety.ts";

import { editFrom, type Edit } from "./turn.ts";

// A result is a list of references to indivisible label/value pairs. The
// model chooses relevance and ordering, never the values or their units.
export type Counts = NonNullable<StepContext["result"]> & { receiptConfirmed?:boolean };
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
  LIST_ONLY:"Locations without verified details", UNRESOLVED:"Unresolved local checks", LIMIT:"Investigation limit",
  BUDGET:"Allowance exhausted", LIST_PENDING:"Listing incomplete", DENIED:"Access denied",
  NO_SESSION:"No active session", SESSION_LOST:"Session ended", WITHDRAWN:"Permission withdrawn",
  CHANGED:"Public information changed", LOOKUP_FAILED:"Lookup failed", UNKNOWN:"Reason unknown",
  PENDING:"Pending lookup", EMPTY:"No public results", UNSUPPORTED:"Unsupported lookup"
};
export function resultContext(data?:Counts) {
  if (!data) return;
  const {checked, possible, held, representativeOnly} = data;
  const reasons=data.reasons?.filter(r=>Object.hasOwn(reasonLabels,r));
  return {checked,possible,held,representativeOnly,...(reasons?.length && {reasons})};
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
    for (const key of selected) notes.push((key==="UNRESOLVED" ? "Local checks: " : "Unchecked: ")+reasonLabels[key as keyof typeof reasonLabels]);
    if (selected.length>1) notes.push("Reasons may overlap.");
    if ("edit" in choice && typeof choice.edit==="string" && choice.edit.startsWith("draft:"))
      notes.push("Draft preparation requires separate site permission.");
    if ("edit" in choice && typeof choice.edit==="string" && choice.edit.startsWith("withdraw:"))
      notes.push("Withdrawal requires your confirmation.");
    if ("status" in choice) {
      if (!status || choice.status!==true) return;
      notes.push(status.rule);
      if (status.receiptConfirmed ?? data?.receiptConfirmed)
        notes.push("A receipt is confirmed for a report in this case. Check its original number below.");
      else if (status.delivery || status.receiptConfirmed===false)
        notes.push("I cannot verify a receipt from this information. Check the original request before sending again.");
    }
    // The visitor can request a control without also asking for a count
    // or receipt. Describe the proposal, never claim that it succeeded.
    const controls = {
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
