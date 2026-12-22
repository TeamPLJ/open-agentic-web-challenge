import { isPlainRecord } from "../../eligibility/check-eligibility.ts";
import { handleChat } from "../handle-chat.ts";
import type { ChatStore } from "../types.ts";
import { showState } from "./show-state.ts";

const CORS_HINT = "Check that your model address allows direct calls from a browser (CORS).";

/** Shows that a call failed. With the visitor's own address, that address may refuse browsers. */
export function showCallFailure(store: ChatStore): void {
  showState(store, { state: "STOP" });
  const { error } = store.view;
  if (error && store.settings?.mode === "BYOK" && store.settings.provider) {
    store.view.error = { ...error, text: `${error.text} ${CORS_HINT}` };
  }
}

export async function saveSettings(store: ChatStore, settings: unknown): Promise<void> {
  store.view.error = null;
  const output = handleChat({ public: true, settings });
  if (!("settings" in output)) return showState(store, { state: "STOP" });
  // What R04 answered before is not true of the new settings.
  store.view.model = null;
  store.settings = output.settings;
  const { epoch } = store;
  try {
    const answer: unknown = await store.deps.configureModel({
      settings: { ...output.settings },
      // After a clear this reader is spent, even once another key is saved.
      readKey: () => (store.epoch === epoch ? store.key : undefined),
    });
    if (store.epoch !== epoch) return;
    if (!isPlainRecord(answer)) return showState(store, { state: "STOP" });
    const { route, ready, state } = answer;
    if (typeof route !== "string" || typeof ready !== "boolean") return showState(store, { state: "STOP" });
    store.view.model = { route, ready };
    if (state !== undefined || !ready) showState(store, { state: state ?? "SETUP" });
  } catch {
    if (store.epoch === epoch) showCallFailure(store);
  }
}

/** The key stays in memory: it is in no view and no settings, and only `readKey` gives it out. */
export function saveKey(store: ChatStore, key: string): void {
  store.key = key.trim() || undefined;
}
