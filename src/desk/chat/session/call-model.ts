/**
 * The model calls of one message. R05 gets a function, not the key or its reader: the
 * route, the key, the address and the cancel signal are bound here, so every agent of the
 * message asks the same provider and model the caller does.
 */
import { callByokModel, type ModelCallResult } from "../../../runtime/router/call-byok-model.ts";
import { halt } from "../../../runtime/router/halt.ts";
import { inheritModelRoute } from "../../../runtime/router/inherit-model-route.ts";
import type { CallModel, ChatStore } from "../types.ts";

export function modelCaller(store: ChatStore, call: AbortController): CallModel {
  const { epoch, moves } = store;
  const route = store.route && { ...store.route };
  // The key saved now, for as long as this message is on its way.
  const readKey = () => (store.epoch === epoch && store.moves === moves ? store.key : undefined);
  const over = () => call.signal.aborted || !store.calls.has(call);
  // After one stop, nothing else is tried for this message.
  let stopped: ModelCallResult | undefined;
  return async messages => {
    if (stopped) return { ...stopped };
    if (over()) return halt("STOP");
    const { provider, model } = route ?? {};
    if (route?.route !== "BYOK" || !provider || !model) return halt("SETUP");
    const result = await callByokModel(inheritModelRoute({ route: "BYOK", ready: true, provider, model }), messages, readKey,
      (url, init) => globalThis.fetch(url, init),
      // Every address of this screen is one the visitor typed into the settings form.
      { origin: "TYPED" }, call.signal);
    if (over()) return halt("STOP");
    if ("state" in result) stopped = result;
    return result;
  };
}
