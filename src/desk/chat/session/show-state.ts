import { stopText } from "../messages.ts";
import type { ChatStore } from "../types.ts";

/** Ticket 02 shows the reason. Until then every state reads as stopped. */
export function showState(store: ChatStore, _result: { state: unknown; code?: unknown }): void {
  store.view.error = { display: "STOP", text: stopText("STOP") };
}
