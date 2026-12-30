import { consultationLedger } from "./consultation.ts";
import type { ChatStore, ChatView } from "../types.ts";

export const emptyView = (): ChatView => ({ replies: [], error: null, report: null, model: null, keyHeld: false });

/** Cancels what is on its way to R05. */
export function cancelCalls(store: ChatStore): void {
  delete store.topics;
  delete store.reviewRequest;
  for (const call of store.calls) call.abort();
  store.calls.clear();
}

/**
 * Fires the reset signal of the connection in use and starts a new one. A write that holds
 * the old signal is not sent, or is cancelled if it is on its way.
 */
export function endConnection(store: ChatStore): void {
  const previous = store.connection;
  store.connection = new AbortController();
  previous.abort();
}

/**
 * Forgets everything this tab holds. Answers still on their way are dropped: each action
 * compares `epoch` with the one it started in. A provider's own copy is not reached.
 */
export function clear(store: ChatStore): void {
  store.epoch += 1;
  store.pending = false;
  delete store.setUp;
  delete store.key;
  delete store.provider;
  delete store.settings;
  delete store.route;
  store.saving = false;
  store.view = emptyView();
  store.consultations = consultationLedger();
  cancelCalls(store);
  endConnection(store);
}
