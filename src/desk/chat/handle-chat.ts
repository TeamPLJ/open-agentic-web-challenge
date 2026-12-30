import { isPlainRecord } from "../eligibility/check-eligibility.ts";
import { replyRule } from "./rules/reply.ts";
import { reportRule } from "./rules/report.ts";
import { sendRule } from "./rules/send.ts";
import { settingsRule } from "./rules/settings.ts";
import { stateRule } from "./rules/state.ts";
import { STOP } from "./rules/stop.ts";
import type { ChatOutput, ChatRule } from "./rules/contract.ts";

/** In order of precedence: only the first rule that applies decides. */
const RULES: ChatRule[] = [reportRule, settingsRule, stateRule, replyRule, sendRule];

/**
 * What to do with one screen event: the value to send or to show. It calls nothing,
 * keeps nothing and leaves the input as it is.
 *
 * The caller's part: put only the fields of that event in the input, and set `public`
 * and `start` in the screen's own code, never from what a user or a model sent.
 */
export function handleChat(input: unknown): ChatOutput {
  try {
    if (!isPlainRecord(input)) return STOP();
    // Each value is read once. The rules only see the copy.
    const fields = { ...input };
    for (const rule of RULES) {
      const output = rule(fields);
      if (output) return output;
    }
    return STOP();
  } catch {
    return STOP();
  }
}
