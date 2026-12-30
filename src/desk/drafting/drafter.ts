import { exact, type Service } from "../../platform/common.ts";
import { category, type Form } from "../../platform/forms/index.ts";
import { safeReply } from "../chat/reply-safety.ts";
import { proposal } from "../chat/case-model.ts";
import type { ChatSession } from "../chat/types.ts";
import type { DeskNetwork } from "../executor/desk-network.ts";
import type { HarmType } from "../eligibility/check-eligibility.ts";

const evidenceKinds = ["ALTERATION", "OTHER_OPERATOR", "PRIVATE_MATERIAL", "SHARING_DENIED"] as const;
export type EvidenceKind = typeof evidenceKinds[number];
export type DraftInput = {
  service: Service; options: Partial<Record<HarmType, Form>>; preferred?: HarmType;
  confirmedEvidence: readonly EvidenceKind[];
};
export type Composition = { category: HarmType; formId: Form; request: string };
export type Drafter = (input: DraftInput, signal: AbortSignal) => Promise<Composition | undefined>;

// Rebuild the list from known codes. Never serialize the original statement or answer values.
// The four-field site report gets its identifiers only after local checks.
export function drafter(network:DeskNetwork, session:Pick<ChatSession,"askForLookup">, ready:()=>boolean):Drafter {
  return async ({service,options,preferred,confirmedEvidence},signal) => {
    const instructions=network.roleInstructions?.("Drafter");
    if (!instructions || signal.aborted || !ready() || !network.delegate("Planner","Drafter")) return;
    if (!Array.isArray(confirmedEvidence)) return;
    const kinds=evidenceKinds.filter(kind=>confirmedEvidence.includes(kind));
    if (kinds.length!==confirmedEvidence.length) return;
    const result=await session.askForLookup([
      {role:"system",content:instructions},
      {role:"user",content:JSON.stringify({service,options,preferred,confirmedEvidence:kinds})}
    ],signal);
    if (signal.aborted || !ready() || !("reply" in result)) return;
    let draft:unknown;
    try {draft=proposal(result.reply);} catch {return;}
    if (!exact(draft,["category","formId","request"]) || !category(draft.category) ||
        (preferred && preferred!==draft.category) || !safeReply(draft.request)) return;
    const formId=options[draft.category];
    if (formId && formId===draft.formId) return {category:draft.category,formId,request:draft.request};
  };
}
