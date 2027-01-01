import { consultationLedger } from "./session/consultation.ts";
import { cancelCalls, clear, emptyView } from "./session/clear.ts";
import { reset, confirmChange, pendingChange, notePeerChange, saveKey, saveSettings } from "./session/model.ts";
import { send } from "./session/send.ts";
import { modelCaller } from "./session/call-model.ts";
import { showReport } from "./session/show-report.ts";
import { showState } from "./session/show-state.ts";
import { resetOnAbort } from "../write/reset-signal.ts";
import type { ChatDependencies, ChatSession, ChatStore } from "./types.ts";

/** One open chat. Every action lives in its own file under `session/`. */
export function createChatSession(deps: ChatDependencies): ChatSession & { retire(): void; rejectKey(): void } {
  const store: ChatStore = {
    deps,
    consultations: consultationLedger(),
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
    consultationUsage: () => store.consultations.report(),
    rejectKey() {
      // Drop a rejected credential without discarding the draft message. Saving
      // a replacement still retires the previous grants and requires consent.
      store.moves++;
      store.changes++;
      delete store.route;
      delete store.key;
      store.view.keyHeld = false;
      store.view.model = { route: "none", ready: false };
      cancelCalls(store);
    },
    retire() {
      if (!store.setUp && !store.settings && !store.saving && !store.key) return;
      store.saves++;
      store.saving = false;
      delete store.settings;
      delete store.provider;
      reset(store);
    },
    send: (message, suggest, procedure, accepted, onStage) => send(store, message, suggest, procedure, accepted, onStage),
    reviewRequest: () => store.reviewRequest,
    publicGoals: () => (store.topics ?? []).filter(t =>
      t === "IMPERSONATION" || t === "SYNTHETIC" || t === "INTIMATE"),
    async askForLookup(messages, signal) {
      if (signal.aborted) return { state: "STOP", calls: 0 };
      if (store.saving || (store.route?.route !== "BYOK" && store.route?.route !== "LOCAL")) return { state: "SETUP", calls: 0 };
      const call = new AbortController();
      const abort = () => call.abort();
      signal.addEventListener("abort", abort, { once: true });
      store.calls.add(call);
      try {
        // The connection probe is a lone user message without an agent role.
        const result = await modelCaller(store, call)(messages, messages[0]?.role==="system" ? "Desk.lookup" : undefined);
        return call.signal.aborted ? { state: "STOP", calls: 0 } : result;
      } finally {
        store.calls.delete(call);
        signal.removeEventListener("abort", abort);
      }
    },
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
