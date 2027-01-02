import { exact, record, type Service } from "../../platform/common.ts";
import { category, type Form } from "../../platform/forms/index.ts";
import { safeReviewReply } from "../chat/reply-safety.ts";
import { proposal } from "../chat/case-model.ts";
import type { ChatSession } from "../chat/types.ts";
import type { DeskNetwork } from "../executor/desk-network.ts";
import type { HarmType } from "../eligibility/check-eligibility.ts";

const evidenceKinds = ["ALTERATION", "OTHER_OPERATOR", "PRIVATE_MATERIAL", "SHARING_DENIED"] as const;
export type EvidenceKind = typeof evidenceKinds[number];
export type DraftInput = {
  service: Service; options: Partial<Record<HarmType, Form>>;
  // Only the visitor's own selection constrains the result.
  preferred?: HarmType; suggested?: HarmType;
  confirmedEvidence: readonly EvidenceKind[];
};
export type Composition = { category: HarmType; formId: Form; request: string };
export type DraftFailure = "hold" | "response" | "wording" | "unavailable";
// This is visitor-facing review text. The status of delivery and any
// response from a site must come from the local receipt path alone.
function reviewText(value:unknown):value is string {
  if (!safeReviewReply(value) || value.length>400 || /\S+@\S+|[\u0000-\u001F]/u.test(value)) return false;
  // "I never approved that edit" can describe an unauthorized change.
  // Look for claims about delivery, moderation or the site's decision.
  if (/\b(?:report|request|submission)\b[^.?!]{0,80}\b(?:was|is|been)\s+(?:already\s+|successfully\s+)?(?:approved|accepted|rejected|submitted|filed|delivered|sent)\b/iu.test(value)) return false;
  return !/\b(?:receipt|request\s+id|(?:site|platform|weave|frame|report|request)\s+(?:(?:has|had|was|is|been|already|successfully)\s+)*(?:submitted|approved|accepted|rejected|filed|delivered|removed|deleted|taken\s+down)|(?:approved|accepted|rejected|submitted|filed|delivered)\s+(?:(?:my|the|your|this)\s+)?(?:report|request)|verified\s+(?:owner|identity)|(?:is|am|are)\s+(?:a\s+)?(?:minor|underage))\b/iu.test(value);
}
export type Drafter = (input: DraftInput, signal: AbortSignal, current?:()=>boolean, failed?:(reason:DraftFailure)=>void) => Promise<Composition | undefined>;

// Rebuild the list from known codes. Never serialize the original statement or answer values.
// The four-field site report gets its identifiers only after local checks.
export function drafter(network:DeskNetwork, session:Pick<ChatSession,"askForLookup">, ready:()=>boolean):Drafter {
  return async ({service,options,preferred,suggested,confirmedEvidence},signal,current,failed) => {
    const instructions=network.roleInstructions?.("Drafter");
    if (!instructions || signal.aborted || !ready() || !network.delegate("Planner","Drafter")) return;
    if (!Array.isArray(confirmedEvidence)) return;
    const kinds=evidenceKinds.filter(kind=>confirmedEvidence.includes(kind));
    if (kinds.length!==confirmedEvidence.length) return;
    if (preferred!==undefined && (!category(preferred) || !options[preferred])) return;
    const hint=!preferred && category(suggested) && options[suggested] && Object.keys(options).length>1
      ? suggested : undefined;
    const result=await session.askForLookup([
      {role:"system",content:instructions},
      {role:"user",content:JSON.stringify({service,options,preferred,suggested:hint,confirmedEvidence:kinds})}
    ],signal);
    if (signal.aborted || !ready() || (current && !current())) return;
    if (!("reply" in result)) { failed?.("unavailable"); return; }
    let draft:unknown;
    try {draft=proposal(result.reply);} catch { failed?.("response"); return; }
    if ((exact(draft,["hold"]) || (exact(draft,["hold","reason"]) && typeof draft.reason==="string")) &&
        draft.hold===true) { failed?.("hold"); return; }
    if (record(draft)) {
      // Only an explicit non-hold or an exact echo of the bound service
      // can accompany a complete draft. No target or form is inferred.
      if (draft.hold===false) delete draft.hold;
      if (draft.service===service) delete draft.service;
    }
    if (!exact(draft,["category","formId","request"]) || !category(draft.category) ||
        (preferred && preferred!==draft.category)) { failed?.("response"); return; }
    const formId=options[draft.category];
    if (!formId || formId!==draft.formId) { failed?.("response"); return; }
    if (!reviewText(draft.request)) { failed?.("wording"); return; }
    return {category:draft.category,formId,request:draft.request};
  };
}
