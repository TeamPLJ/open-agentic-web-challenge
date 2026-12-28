import { checkAddress } from "../address/check-address.ts";
import { exact, text } from "../../platform/common.ts";
import { isHarmType, type HarmType } from "../eligibility/check-eligibility.ts";

/** Suggestions are not evidence. No accounts, sites, personal facts or grants
 * may be imported from an agent answer. Plain answers remain display-only. */
export function suggestedTypes(value: unknown): HarmType[] | undefined {
  if (!exact(value, ["reply", "suggestions"]) || !text(value.reply, 4000)) return;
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

/** Only act on an explicit correction to a single suggestion. A mixed or
 * ambiguous description stays editable and goes through the clarification UI. */
export function clarification(message: string, previous: string[], added: string[]) {
  const terms: Record<string, string[]> = {
    SYNTHETIC: ["합성", "조작", "altered images", "image manipulation"],
    IMPERSONATION: ["사칭", "impersonation"],
    NCII: ["사적 이미지 유포", "intimate images"],
  };
  if (added.length !== 1 || !previous.length) return;
  const line = message.toLowerCase().trim().replace(/[.!。]+$/u, "");
  for (const next of terms[added[0]] ?? []) {
    if ([next + "도 있어요", next + "도 있습니다", next + "도요", "also " + next, next + " too"].includes(line)) return "add";
    if (previous.length !== 1) continue;
    for (const old of terms[previous[0]] ?? []) {
      if (["이 아니라 ", "가 아니라 ", " 말고 "].some(join =>
        ["이에요","예요","입니다",""].some(end => line === old + join + next + end)) ||
        line === next + ", not " + old || line === "not " + old + " but " + next) return "replace";
    }
  }
}
