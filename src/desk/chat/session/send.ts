import { isPlainRecord } from "../../eligibility/check-eligibility.ts";
import { handleChat } from "../handle-chat.ts";
import type { ChatStore } from "../types.ts";
import { modelCaller } from "./call-model.ts";
import { showCallFailure, showState } from "./show-state.ts";

/** Puts a stop up and says the message was not taken. */
function refuse(store: ChatStore, result: { state: unknown; code?: unknown }): false {
  showState(store, result);
  return false;
}

export async function send(store: ChatStore, message: string): Promise<boolean> {
  store.view.error = null;
  const output = handleChat({ public: true, start: true, message });
  if (!("agent" in output)) return refuse(store, { state: "STOP" });
  if (store.saving || store.view.model?.ready === false) return refuse(store, { state: "SETUP" });
  const { epoch, changes } = store;
  // A clear leaves nothing to say. After a change of settings the screen says why nothing came.
  const dropped = () => {
    if (store.epoch !== epoch) return true;
    if (store.changes === changes) return false;
    if (!store.view.error) showState(store, { state: "RESET" });
    return true;
  };
  const call = new AbortController();
  store.calls.add(call);
  try {
    // A copy: what R05 does to it does not reach the next call.
    const modelRoute = store.route && { ...store.route };
    const result = await store.deps.runAgent(output, { signal: call.signal,
      callModel: modelCaller(store, call), ...(modelRoute && { modelRoute }) });
    if (dropped()) return false;
    if (!isPlainRecord(result)) return refuse(store, { state: "STOP" });
    const { reply, state, code } = result;
    if (state !== undefined) return refuse(store, { state, code });
    const shown = handleChat({ public: true, reply });
    if (!("display" in shown) || typeof shown.display !== "string") return refuse(store, { state: "STOP" });
    store.view.replies.push(shown.display);
    return true;
  } catch {
    if (!dropped()) showCallFailure(store);
    return false;
  } finally {
    store.calls.delete(call);
  }
}
