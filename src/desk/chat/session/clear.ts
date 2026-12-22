import type { ChatStore, ChatView } from "../types.ts";

export const emptyView = (): ChatView => ({ replies: [], error: null, report: null, model: null, keyHeld: false });

/**
 * Forgets everything this tab holds. Answers still on their way are dropped: each action
 * compares `epoch` with the one it started in. A provider's own copy is not reached.
 */
export function clear(store: ChatStore): void {
  store.epoch += 1;
  delete store.key;
  delete store.provider;
  delete store.settings;
  store.saving = false;
  store.view = emptyView();
}
