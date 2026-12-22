import { isPlainRecord } from "../../eligibility/check-eligibility.ts";
import { handleChat } from "../handle-chat.ts";
import type { ChatStore } from "../types.ts";
import { showCallFailure } from "./model.ts";
import { showState } from "./show-state.ts";

export async function send(store: ChatStore, message: string): Promise<void> {
  store.view.error = null;
  const output = handleChat({ public: true, start: true, message });
  if (!("agent" in output)) return showState(store, { state: "STOP" });
  if (store.view.model?.ready === false) return showState(store, { state: "SETUP" });
  const { epoch } = store;
  try {
    const result = await store.deps.runAgent(output);
    if (store.epoch !== epoch) return;
    if (!isPlainRecord(result)) return showState(store, { state: "STOP" });
    const { reply, state, code } = result;
    if (state !== undefined) return showState(store, { state, code });
    const shown = handleChat({ public: true, reply });
    if ("display" in shown && typeof shown.display === "string") store.view.replies.push(shown.display);
    else showState(store, { state: "STOP" });
  } catch {
    if (store.epoch === epoch) showCallFailure(store);
  }
}
