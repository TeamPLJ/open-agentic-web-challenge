import { isPlainRecord } from "../../eligibility/check-eligibility.ts";
import { handleChat } from "../handle-chat.ts";
import type { ChatStore, Settings } from "../types.ts";
import { showCallFailure, showState } from "./show-state.ts";

/** Every reader given so far is spent with it. */
function dropKey(store: ChatStore): void {
  store.moves += 1;
  delete store.key;
  store.view.keyHeld = false;
}

const isSame = (before: Settings | undefined, after: Settings) =>
  before?.mode === after.mode && before.provider === after.provider && before.model === after.model;

/** A key is for the provider it was entered for, so another one does not get it. */
function moveTo(store: ChatStore, provider: string | undefined): void {
  if (provider === undefined) return;
  if (store.provider !== undefined && store.provider !== provider) dropKey(store);
  store.provider = provider;
}

/** The key is not a setting: settings that have it in them go nowhere. */
const holdsKey = ({ provider, model }: Settings, key: string | undefined) =>
  key !== undefined && [provider, model].some((text) => text?.includes(key));

/** A message held back while R04 was asked can be sent now. */
function dropSetupNotice(store: ChatStore): void {
  if (store.view.error?.display === "SETUP") store.view.error = null;
}

export async function saveSettings(store: ChatStore, settings: unknown): Promise<void> {
  store.view.error = null;
  const output = handleChat({ public: true, settings });
  if (!("settings" in output) || holdsKey(output.settings, store.key)) return showState(store, { state: "STOP" });
  if (!isSame(store.settings, output.settings)) store.changes += 1;
  moveTo(store, output.settings.provider);
  // What R04 answered before is not true of the new settings.
  store.view.model = null;
  store.settings = output.settings;
  const { epoch, moves } = store;
  store.saves += 1;
  const save = store.saves;
  store.saving = true;
  // Only the last save, in a tab that was not cleared since, is answered for.
  const stale = () => store.epoch !== epoch || store.saves !== save;
  try {
    const answer: unknown = await store.deps.configureModel({
      settings: { ...output.settings },
      // After a clear or another provider this reader is spent, even once another key is saved.
      readKey: () => (store.epoch === epoch && store.moves === moves ? store.key : undefined),
    });
    if (stale()) return;
    if (!isPlainRecord(answer)) return showState(store, { state: "STOP" });
    const { route, ready, state } = answer;
    // R04's RESET names the key among what is dropped, and no route can be used after it.
    if (state === "RESET") {
      dropKey(store);
      store.view.model = { route: "none", ready: false };
      return showState(store, { state });
    }
    if (typeof route !== "string" || typeof ready !== "boolean") return showState(store, { state: "STOP" });
    store.view.model = { route, ready };
    if (state !== undefined || !ready) showState(store, { state: state ?? "SETUP" });
    else dropSetupNotice(store);
  } catch {
    if (!stale()) showCallFailure(store);
  } finally {
    if (!stale()) store.saving = false;
  }
}

/** Stops using the saved settings: what R04 answers about them is not used either. */
function forget(store: ChatStore): void {
  delete store.settings;
  store.saves += 1;
  store.changes += 1;
  store.saving = false;
  store.view.model = { route: "none", ready: false };
  showState(store, { state: "STOP" });
}

/** The key stays in memory: it is in no view and no settings, and only `readKey` gives it out. */
export function saveKey(store: ChatStore, key: string): Promise<void> {
  store.key = key.trim() || undefined;
  store.view.keyHeld = store.key !== undefined;
  if (store.settings && holdsKey(store.settings, store.key)) {
    forget(store);
    return Promise.resolve();
  }
  // R04 was asked before it could read this key, answered or not, so it is asked again.
  return store.settings ? saveSettings(store, { ...store.settings }) : Promise.resolve();
}
