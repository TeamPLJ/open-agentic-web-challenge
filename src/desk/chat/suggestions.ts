import { checkAddress } from "../address/check-address.ts";
import { exact, text } from "../../platform/common.ts";
import { isHarmType, type HarmType } from "../eligibility/check-eligibility.ts";

/** Suggestions are not evidence. No accounts, sites, personal facts or grants
 * may be imported from an agent answer. Plain answers remain display-only. */
export function suggestedTypes(value: unknown): HarmType[] | undefined {
  if (!exact(value, ["reply", "suggestions"]) || !text(value.reply, Infinity)) return;
  const raw = value.suggestions;
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > 3) return;
  const items: unknown[] = raw.map(item => item === "INTIMATE" ? "NCII" : item);
  if (items.every(isHarmType) && new Set(items).size === items.length) return items;
}

/** Share the same punctuation boundary for both intake and follow-up labels.
 * Do not extract a partial match, embedded link or account from prose. */
export function chatLink(token: string) {
  return checkAddress(token.replace(/^[("“‘<「『]+/u, "").replace(/[.,!;)”’">。！？」』]+$/u, ""));
}

// B04. The model can express the visitor's goal differently for each
// public service without receiving a list of the person's qualified harms.
// The device intersects this plan with current evidence on each version.
export type ReasonPlan = {
  order: HarmType[];
  byService: Partial<Record<"PHOTO"|"PROFILE"|"VIDEO",HarmType[]>>;
};

export function reasonPlan(order: HarmType[], preference?: unknown): ReasonPlan | undefined {
  const plan: ReasonPlan = {order:[...order],byService:{}};
  if (preference === undefined) return plan;
  if (!preference || typeof preference !== "object" || Array.isArray(preference)) return;
  for (const [key, names] of Object.entries(preference)) {
    if (key !== "PHOTO" && key !== "PROFILE" && key !== "VIDEO") return;
    if (Array.isArray(names) && !names.length) continue;
    const choices = suggestedTypes({reply:"review", suggestions:names});
    if (!choices?.every(type=>order.includes(type))) return;
    plan.byService[key] = choices;
  }
  return plan;
}
export function proposedReason(plan: ReasonPlan | undefined, service: string, reasons: HarmType[]) {
  if (!plan || !["PHOTO","PROFILE","VIDEO"].includes(service)) return;
  const primary = plan.byService[service as keyof ReasonPlan["byService"]] ?? [];
  return [...primary,...plan.order].find(reason=>reasons.includes(reason) &&
    !(service==="VIDEO" && reason==="IMPERSONATION"));
}
