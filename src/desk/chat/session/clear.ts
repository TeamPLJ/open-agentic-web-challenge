import type { ChatStore, ChatView } from "../types.ts";

export const emptyView = (): ChatView => ({ replies: [], error: null, report: null, model: null, keyHeld: false });

/** Cancels what is on its way to R05. */
export function cancelCalls(store: ChatStore): void {
  for (const call of store.calls) call.abort();
  store.calls.clear();
}

/**
 * Forgets everything this tab holds. Answers still on their way are dropped: each action
 * compares `epoch` with the one it started in. A provider's own copy is not reached.
 */
export function clear(store: ChatStore): void {
  store.epoch += 1;
  cancelCalls(store);
  delete store.setUp;
  delete store.key;
  delete store.provider;
  delete store.settings;
  delete store.route;
  store.saving = false;
  store.view = emptyView();
}
