import { handleChat } from "../handle-chat.ts";
import { stopText } from "../messages.ts";
import type { ChatStore } from "../types.ts";

const CORS_HINT = "Check that your model address allows direct calls from a browser (CORS).";

export function showState(store: ChatStore, result: { state: unknown; code?: unknown; action?: "priority" }): void {
  const output = handleChat({ public: true, state: result.state, code: result.code });
  // Only a state that is not a string has nothing to display.
  const display = "display" in output && typeof output.display === "string" ? output.display : "STOP";
  const code = "code" in output ? output.code : undefined;
  store.view.error = { display, ...(result.action && { action:result.action }), ...(code === undefined ? {} : { code }), text: stopText(display) };
}

/** Shows that a call failed. With the visitor's own address, that address may refuse browsers. */
export function showCallFailure(store: ChatStore): void {
  showState(store, { state: "STOP" });
  const { error } = store.view;
  if (error && store.settings?.mode === "BYOK" && store.settings.provider) {
    store.view.error = { ...error, text: `${error.text} ${CORS_HINT}` };
  }
}
