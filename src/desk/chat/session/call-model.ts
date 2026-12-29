/**
 * The model calls of one message. R05 gets a function, not the key or its reader: the
 * route, the key, the address and the cancel signal are bound here, so every agent of the
 * message asks the same provider and model the caller does.
 */
import { callByokModel, type ModelCallResult } from "../../../runtime/router/call-byok-model.ts";
import { halt } from "../../../runtime/router/halt.ts";
import type { CallModel, ChatStore } from "../types.ts";

export function modelCaller(store: ChatStore, call: AbortController): CallModel {
  const { epoch, moves, changes } = store;
  const route = store.route && { ...store.route };
  const { modelAddress, onModelFailure } = store.deps;
  // Legacy direct callers supply their own typed settings. The desk always supplies modelAddress.
  const address = route && (modelAddress ? modelAddress(route) : { origin: "TYPED" } as const);
  const over = () => call.signal.aborted || !store.calls.has(call) || store.epoch !== epoch ||
    store.pending || store.moves !== moves || store.changes !== changes ||
    (modelAddress && route && modelAddress(route) !== address);
  // Recheck after asynchronous confirmation, including a replacement at the same URL.
  const readKey = () => over() ? undefined : store.key;
  // After one stop, nothing else is tried for this message.
  let stopped: ModelCallResult | undefined;
  return async (messages, guide) => {
    if (over()) return halt("STOP");
    if (stopped) return { ...stopped };
    const { provider, model } = route ?? {};
    if ((route?.route !== "BYOK" && route?.route !== "LOCAL") || !provider || !model || !address) return halt("SETUP");
    const result = await callByokModel({ route: route.route, ready: true, provider, model }, messages, readKey,
      (url, init) => globalThis.fetch(url, init),
      address, call.signal, failure => { if (!over()) onModelFailure?.(failure); }, guide);
    if (over()) return halt("STOP");
    if ("state" in result) stopped = result;
    return result;
  };
}
