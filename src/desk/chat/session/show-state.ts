import { handleChat } from "../handle-chat.ts";
import { stopText } from "../messages.ts";
import type { ChatStore } from "../types.ts";

export function showState(store: ChatStore, result: { state: unknown; code?: unknown }): void {
  const output = handleChat({ public: true, state: result.state, code: result.code });
  // Only a state that is not a string has nothing to display.
  const display = "display" in output && typeof output.display === "string" ? output.display : "STOP";
  const code = "code" in output ? output.code : undefined;
  store.view.error = { display, ...(code === undefined ? {} : { code }), text: stopText(display) };
}
