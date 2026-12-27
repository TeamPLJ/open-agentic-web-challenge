import { clear, emptyView } from "./session/clear.ts";
import { confirmChange, pendingChange, notePeerChange, saveKey, saveSettings } from "./session/model.ts";
import { send } from "./session/send.ts";
import { showReport } from "./session/show-report.ts";
import { showState } from "./session/show-state.ts";
import { resetOnAbort } from "../write/reset-signal.ts";
import type { ChatDependencies, ChatSession, ChatStore } from "./types.ts";

/** One open chat. Every action lives in its own file under `session/`. */
export function createChatSession(deps: ChatDependencies): ChatSession {
  const store: ChatStore = {
    deps,
    epoch: 0,
    saves: 0,
    saving: false,
    changes: 0,
    moves: 0,
    pending: false,
    calls: new Set(),
    connection: new AbortController(),
    view: emptyView(),
  };
  return {
    send: (message) => send(store, message),
    showState: (result) => showState(store, result),
    saveSettings: (settings, key) => saveSettings(store, settings, key),
    pendingChange: () => pendingChange(store),
    confirmChange: version => confirmChange(store, version),
    onReset(discard) {
      function watch() {
        store.connection.signal.addEventListener("abort", () => {
          watch();
          discard();
        }, { once: true });
      }
      watch();
    },
    notePeerChange: () => notePeerChange(store),
    saveKey: (key) => saveKey(store, key),
    showReport: (input) => showReport(store, input),
    clear: () => clear(store),
    resetSignal: () => resetOnAbort(store.connection.signal),
    view: () => structuredClone(store.view),
  };
}
