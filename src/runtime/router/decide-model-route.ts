/**
 * The R04 test boundary: which way a model request may go. It decides from the
 * input alone and reads and writes nothing external. `keyReady` says whether a
 * key is held; the key itself is not an input, so no result can carry it.
 */

import { namesUser } from "../../desk/chat/rules/settings.ts";

export type RouterInput = {
  /** "DEFAULT" or "BYOK". Anything else stops. */
  mode: string;
  /** Whether the default inference service was checked to be usable. */
  defaultAvailable: boolean;
  /** Whether a key is held for BYOK. */
  keyReady: boolean;
  provider: string;
  model: string;
  /** Whether the browser can call the BYOK provider itself. */
  direct: boolean;
  /** R04-02 decides on this; it has no effect yet. */
  peerChange: boolean;
  /** Whether provider, model or key changed. R04-02 decides on this; it has no effect yet. */
  settingsChanged?: boolean;
};

export type RouterResult =
  | { route: "BYOK"; provider: string; model: string; ready: true }
  | { route: "DEFAULT"; ready: true }
  | { state: "SETUP" | "STOP"; calls: 0 };

const halt = (state: "SETUP" | "STOP"): RouterResult => ({ state, calls: 0 });

export function decideModelRoute(input: RouterInput): RouterResult {
  const { mode, defaultAvailable, keyReady, provider, model, direct } = input;
  // The visitor's own provider and key play no part on the default route.
  if (mode === "DEFAULT") return defaultAvailable ? { route: "DEFAULT", ready: true } : halt("SETUP");
  if (mode !== "BYOK" || namesUser(provider)) return halt("STOP");
  if (!keyReady || !direct || !provider.trim() || !model.trim()) return halt("SETUP");
  return { route: "BYOK", provider, model, ready: true };
}
