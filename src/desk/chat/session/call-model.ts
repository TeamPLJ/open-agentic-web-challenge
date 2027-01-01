import { decidingWithdrawal, pendingDecision } from "../../decision.ts";
/**
 * The model calls of one message. R05 gets a function, not the key or its reader: the
 * route, the key, the address and the cancel signal are bound here, so every agent of the
 * message asks the same provider and model the caller does.
 */
import { callByokModel, type ModelCallResult } from "../../../runtime/router/call-byok-model.ts";
import { halt } from "../../../runtime/router/halt.ts";
import type { ConsultationTurn } from "./consultation.ts";
import type { CallModel, ChatStore } from "../types.ts";

export function modelCaller(store: ChatStore, call: AbortController, turn?: ConsultationTurn): CallModel {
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
  return async (messages, operation) => {
    if (over()) return halt("STOP");
    if (stopped) return { ...stopped };
    const { provider, model } = route ?? {};
    if ((route?.route !== "BYOK" && route?.route !== "LOCAL") || !provider || !model || !address) return halt("SETUP");
    const selected = { route: route.route, ready: true, provider, model } as const;
    const request = async () => {
      // Never release a queued provider turn before the decision. A confirmed
      // reset invalidates the captured route and turn before this wakes.
      while (decidingWithdrawal() && !over()) await pendingDecision();
      if (over() || stopped || turn?.blocked()) return Promise.resolve(stopped ?? halt("STOP"));
      return callByokModel(selected, messages, readKey, (url, init) => {
        if (decidingWithdrawal() || over() || (turn && "state" in turn.check("model", selected.route === "BYOK"))) {
          throw new Error("Stopped before model request");
        }
        return globalThis.fetch(url, init);
      }, address, call.signal, failure => {
        if (!over() && !turn?.blocked()) onModelFailure?.(failure);
      }, operation);
    };
    const result = await (turn ? turn.run(request) : request());
    if (over() || turn?.blocked()) return halt("STOP");
    if ("state" in result) stopped = result;
    return result;
  };
}
