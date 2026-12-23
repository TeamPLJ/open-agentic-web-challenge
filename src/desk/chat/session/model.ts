import { isPlainRecord } from "../../eligibility/check-eligibility.ts";
import { handleChat } from "../handle-chat.ts";
import type { ChatStore, Settings } from "../types.ts";
import { cancelCalls } from "./clear.ts";
import { showCallFailure, showState } from "./show-state.ts";

/** Every reader given so far is spent with it. */
function dropKey(store: ChatStore): void {
  store.moves += 1;
  delete store.key;
  store.view.keyHeld = false;
}

const isSame = (before: Settings | undefined, after: Settings) =>
  before?.mode === after.mode && before.provider === after.provider && before.model === after.model;

/** Whether provider, model or a key that was in use differ from what is set up. */
const isChange = ({ setUp, keys }: ChatStore, settings: Settings) =>
  setUp !== undefined && (!isSame(setUp.settings, settings) || (setUp.keys !== undefined && setUp.keys !== keys));

/** A message already sent is not answered for, and its call is cancelled. */
function interrupt(store: ChatStore): void {
  store.changes += 1;
  cancelCalls(store);
}

/** R04 cleared session, grant, approval and key. The chat holds the first and the last. */
function reset(store: ChatStore): void {
  dropKey(store);
  interrupt(store);
  delete store.setUp;
  store.view.replies = [];
  store.view.report = null;
  store.view.model = { route: "none", ready: false };
  showState(store, { state: "RESET" });
}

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
  const settingsChanged = isChange(store, output.settings);
  if (settingsChanged || !isSame(store.settings, output.settings)) interrupt(store);
  moveTo(store, output.settings.provider);
  // What R04 answered before is not true of the new settings.
  store.view.model = null;
  store.settings = output.settings;
  const { epoch, moves } = store;
  // The default route uses no key, so a key entered there is not one that is in use.
  const keys = output.settings.mode === "BYOK" && store.key !== undefined ? store.keys : undefined;
  store.saves += 1;
  const save = store.saves;
  store.saving = true;
  // Only the last save, in a tab that was not cleared since, is answered for.
  const stale = () => store.epoch !== epoch || store.saves !== save;
  try {
    const answer: unknown = await store.deps.configureModel({
      settings: { ...output.settings },
      settingsChanged,
      // After a clear or another provider this reader is spent, even once another key is saved.
      readKey: () => (store.epoch === epoch && store.moves === moves ? store.key : undefined),
    });
    if (stale()) return;
    if (!isPlainRecord(answer)) return showState(store, { state: "STOP" });
    const { route, ready, state } = answer;
    // No route can be used after it, until the new settings are saved or their key entered.
    if (state === "RESET") return reset(store);
    if (typeof route !== "string" || typeof ready !== "boolean") return showState(store, { state: "STOP" });
    store.view.model = { route, ready };
    if (state !== undefined || !ready) showState(store, { state: state ?? "SETUP" });
    else {
      store.setUp = { settings: output.settings, keys };
      dropSetupNotice(store);
    }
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
  interrupt(store);
  store.saving = false;
  store.view.model = { route: "none", ready: false };
  showState(store, { state: "STOP" });
}

/** The key stays in memory: it is in no view and no settings, and only `readKey` gives it out. */
export function saveKey(store: ChatStore, key: string): Promise<void> {
  const next = key.trim() || undefined;
  if (next !== store.key) store.keys += 1;
  store.key = next;
  store.view.keyHeld = store.key !== undefined;
  if (store.settings && holdsKey(store.settings, store.key)) {
    forget(store);
    return Promise.resolve();
  }
  // R04 was asked before it could read this key, answered or not, so it is asked again.
  return store.settings ? saveSettings(store, { ...store.settings }) : Promise.resolve();
}
