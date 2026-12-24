import { isPlainRecord } from "../../eligibility/check-eligibility.ts";
import { handleChat } from "../handle-chat.ts";
import { NO_ROUTE } from "../no-route.ts";
import type { CallerRoute, ChatStore, Settings } from "../types.ts";
import { cancelCalls, endConnection } from "./clear.ts";
import { showCallFailure, showState } from "./show-state.ts";

/** Every reader given so far is spent with it. */
function spendReaders(store: ChatStore): void {
  store.moves += 1;
}

function dropKey(store: ChatStore): void {
  spendReaders(store);
  delete store.key;
  store.view.keyHeld = false;
}

const isSame = (before: Settings | undefined, after: Settings) =>
  before?.mode === after.mode && before.provider === after.provider && before.model === after.model;

/** Whether provider, model or a key that was in use differ from what is set up. */
const isChange = ({ setUp, keyVersion }: ChatStore, settings: Settings) =>
  setUp !== undefined &&
  (!isSame(setUp.settings, settings) || (setUp.keyVersion !== undefined && setUp.keyVersion !== keyVersion));

/** Whether only a key that was in use differs from what is set up: a new one was entered, or none. */
const isKeyReplaced = ({ setUp, keyVersion }: ChatStore, settings: Settings) =>
  setUp?.keyVersion !== undefined && setUp.keyVersion !== keyVersion && isSame(setUp.settings, settings);

/** A message already sent is not answered for, and its call is cancelled. */
function interrupt(store: ChatStore): void {
  store.changes += 1;
  cancelCalls(store);
}

/**
 * R04 cleared session, grant, approval and key. The chat holds the first and the last.
 * `keepNewKey` is for a key that replaced the one in use, so it is not entered twice. It is
 * never set when provider, model or mode changed: that key may be another provider's.
 */
function reset(store: ChatStore, keepNewKey: boolean): void {
  if (keepNewKey) spendReaders(store);
  else dropKey(store);
  interrupt(store);
  endConnection(store);
  delete store.setUp;
  delete store.route;
  store.view.replies = [];
  store.view.report = null;
  store.view.model = { ...NO_ROUTE };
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

/** Only these names are copied from R04's answer, so nothing else it holds reaches R05. */
function callerRoute(route: string, { provider, model }: Record<string, unknown>): CallerRoute {
  return {
    route,
    ready: true,
    ...(typeof provider === "string" && { provider }),
    ...(typeof model === "string" && { model }),
  };
}

export async function saveSettings(store: ChatStore, settings: unknown, peerChange = false): Promise<void> {
  store.view.error = null;
  const output = handleChat({ public: true, settings });
  if (!("settings" in output) || holdsKey(output.settings, store.key)) return showState(store, { state: "STOP" });
  const settingsChanged = isChange(store, output.settings);
  const keyReplaced = isKeyReplaced(store, output.settings);
  if (settingsChanged || !isSame(store.settings, output.settings)) interrupt(store);
  // R04 will answer RESET. A write does not wait for that answer to be held back.
  if (settingsChanged) endConnection(store);
  moveTo(store, output.settings.provider);
  // What R04 answered before is not true of the new settings.
  store.view.model = null;
  delete store.route;
  store.settings = output.settings;
  const { epoch, moves } = store;
  // The default route uses no key, so a key entered there is not one that is in use.
  const keyVersion = output.settings.mode === "BYOK" && store.key !== undefined ? store.keyVersion : undefined;
  store.saves += 1;
  const save = store.saves;
  store.saving = true;
  // Only the last save, in a tab that was not cleared since, is answered for.
  const stale = () => store.epoch !== epoch || store.saves !== save;
  try {
    const answer: unknown = await store.deps.configureModel({
      settings: { ...output.settings },
      settingsChanged,
      peerChange,
      // After a clear or another provider this reader is spent, even once another key is saved.
      readKey: () => (store.epoch === epoch && store.moves === moves ? store.key : undefined),
    });
    if (stale()) return;
    if (!isPlainRecord(answer)) return showState(store, { state: "STOP" });
    const { route, ready, state } = answer;
    // No route can be used after it, until the new settings are saved or their key entered.
    if (state === "RESET") return reset(store, keyReplaced);
    if (typeof route !== "string" || typeof ready !== "boolean") return showState(store, { state: "STOP" });
    store.view.model = { route, ready };
    if (state !== undefined || !ready) showState(store, { state: state ?? "SETUP" });
    else {
      store.setUp = { settings: output.settings, keyVersion };
      store.route = callerRoute(route, answer);
      dropSetupNotice(store);
    }
  } catch {
    if (!stale()) showCallFailure(store);
  } finally {
    if (!stale()) store.saving = false;
  }
}

/**
 * A message on its way is dropped, and R04 is asked about the saved settings with the peer's
 * try. Without any, there is no one to ask about and no route to send on.
 */
export function notePeerChange(store: ChatStore): Promise<void> {
  interrupt(store);
  if (store.settings) return saveSettings(store, { ...store.settings }, true);
  store.view.model = { ...NO_ROUTE };
  showState(store, { state: "STOP" });
  return Promise.resolve();
}

/**
 * Stops using the saved settings: what R04 answers about them is not used either. If the key
 * just entered replaced one in use, what was said with that one goes as after a RESET.
 */
function forget(store: ChatStore, settings: Settings): void {
  delete store.settings;
  store.saves += 1;
  store.saving = false;
  if (isChange(store, settings)) return reset(store, true);
  interrupt(store);
  delete store.route;
  store.view.model = { ...NO_ROUTE };
  showState(store, { state: "STOP" });
}

/** The key stays in memory: it is in no view and no settings, and only `readKey` gives it out. */
export function saveKey(store: ChatStore, key: string): Promise<void> {
  const next = key.trim() || undefined;
  if (next !== store.key) store.keyVersion += 1;
  store.key = next;
  store.view.keyHeld = store.key !== undefined;
  if (store.settings && holdsKey(store.settings, store.key)) {
    forget(store, store.settings);
    return Promise.resolve();
  }
  // R04 was asked before it could read this key, answered or not, so it is asked again.
  return store.settings ? saveSettings(store, { ...store.settings }) : Promise.resolve();
}
