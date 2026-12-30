import { isPlainRecord } from "../../eligibility/check-eligibility.ts";
import { handleChat } from "../handle-chat.ts";
import { NO_ROUTE } from "../no-route.ts";
import type { CallerRoute, ChatStore, Settings } from "../types.ts";
import { cancelCalls, endConnection } from "./clear.ts";
import { showCallFailure, showState } from "./show-state.ts";

const isSame = (before: Settings | undefined, after: Settings) =>
  before?.mode === after.mode && before.provider === after.provider && before.model === after.model;

const holdsKey = ({ provider, model }: Settings, key: string | undefined) =>
  key !== undefined && [provider, model].some((text) => text?.includes(key));

function interrupt(store: ChatStore): void {
  store.changes++;
  store.moves++;
  delete store.route;
  cancelCalls(store);
}

/** Retire readers and grants before installing any replacement key. The case belongs to the tab. */
export function reset(store: ChatStore): void {
  delete store.view.goal;
  delete store.view.priority;
  store.pending = true;
  delete store.setUp;
  delete store.key;
  store.view.keyHeld = false;
  store.view.model = { ...NO_ROUTE };
  showState(store, { state: "RESET" });
  interrupt(store);
  endConnection(store);
}

function callerRoute(route: string, { provider, model }: Record<string, unknown>): CallerRoute {
  return {
    route,
    ready: true,
    ...(typeof provider === "string" && { provider }),
    ...(typeof model === "string" && { model }),
  };
}

export function pendingChange(store: ChatStore) {
  if (!store.pending) return;
  const { provider, model } = store.settings ?? {};
  return { version: store.saves, provider, model,
    canConfirm: !!(provider && model && (store.key || store.settings?.mode === "LOCAL") && !store.saving) };
}

export async function confirmChange(store: ChatStore, version: number): Promise<boolean> {
  const change = pendingChange(store);
  if (!change?.canConfirm || change.version !== version || !store.settings) return false;
  await configure(store, store.settings, false, false);
  return store.saves === version + 1 && !store.pending && !!store.route;
}

/** A RESET is consumed once. Confirmation uses the current settings without replaying it. */
async function configure(store: ChatStore, settings: Settings, settingsChanged: boolean, peerChange: boolean) {
  const { epoch, moves } = store;
  const save = ++store.saves;
  store.saving = true;
  delete store.route;
  if (!settingsChanged) {
    store.view.model = null;
    store.view.error = null;
  }
  const stale = () => store.epoch !== epoch || store.saves !== save || store.moves !== moves;
  try {
    const answer: unknown = await store.deps.configureModel({
      settings: { ...settings }, settingsChanged, peerChange,
      readKey: () => stale() || settingsChanged || peerChange ? undefined : store.key,
    });
    if (stale()) return;
    if (peerChange) {
      store.view.model = { ...NO_ROUTE };
      return showState(store, { state: "STOP" });
    }
    if (settingsChanged) return;
    if (!isPlainRecord(answer)) return showState(store, { state: "STOP" });
    const { route, ready, state } = answer;
    if (state === "RESET") {
      store.saving = false;
      return reset(store);
    }
    if (typeof route !== "string" || typeof ready !== "boolean") return showState(store, { state: "STOP" });
    store.view.model = { route, ready };
    if (state !== undefined || !ready) showState(store, { state: state ?? "SETUP" });
    else {
      store.pending = false;
      store.setUp = { keyed: settings.mode === "LOCAL" || (settings.mode === "BYOK" && !!store.key) };
      store.route = callerRoute(route, answer);
      if (store.view.error?.display === "SETUP") store.view.error = null;
    }
  } catch {
    if (!stale()) showCallFailure(store);
  } finally {
    if (!stale()) store.saving = false;
  }
}

export async function saveSettings(store: ChatStore, input: unknown, key?: string): Promise<void> {
  const output = handleChat({ public: true, settings: input });
  if (!("settings" in output) || holdsKey(output.settings, store.key) || holdsKey(output.settings, key?.trim() || undefined)) {
    // A failed replacement cannot leave an old route or confirmation usable.
    if (store.settings) {
      delete store.settings;
      delete store.provider;
      store.saves++;
      store.saving = false;
      reset(store);
    }
    return showState(store, { state: "STOP" });
  }
  const { settings } = output;
  const moved = !isSame(store.settings, settings);
  const differentProvider = store.provider !== undefined && settings.provider !== undefined && store.provider !== settings.provider;
  const next = key === undefined ? (differentProvider ? undefined : store.key) : key.trim() || undefined;
  const replaced = store.key !== next;
  const changed = store.setUp ? moved || (store.setUp.keyed && replaced) :
    store.pending && !!store.settings && (moved || replaced);
  if (changed) reset(store);
  else if (moved || (replaced && store.key && !store.setUp)) {
    interrupt(store);
    if (store.settings) endConnection(store);
  } else if (replaced) store.moves++;

  if (settings.provider !== undefined) store.provider = settings.provider;
  store.settings = settings;
  // A key typed together with the destination belongs to the new generation only.
  store.key = changed && moved && key === undefined ? undefined : next;
  store.view.keyHeld = !!store.key;
  if (store.pending && !changed && settings.mode !== "DEFAULT") {
    store.saves++;
    return;
  }
  return configure(store, settings, changed, false);
}

export function notePeerChange(store: ChatStore): Promise<void> {
  interrupt(store);
  if (store.settings) return configure(store, store.settings, false, true);
  store.view.model = { ...NO_ROUTE };
  showState(store, { state: "STOP" });
  return Promise.resolve();
}

export function saveKey(store: ChatStore, key: string): Promise<void> {
  const next = key.trim() || undefined;
  if (store.settings && !holdsKey(store.settings, next)) return saveSettings(store, store.settings, key);
  if (store.settings) {
    // A key embedded in a previously saved field must disappear from the confirmation too.
    delete store.settings;
    delete store.provider;
    store.saves++;
    store.saving = false;
    if (store.setUp?.keyed || store.pending) reset(store);
    else {
      interrupt(store);
      delete store.setUp;
      store.view.model = { ...NO_ROUTE };
      showState(store, { state: "STOP" });
    }
  }
  store.key = next;
  store.view.keyHeld = !!next;
  return Promise.resolve();
}
