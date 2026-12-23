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
  /** Whether a peer site tried to change the router or the key. */
  peerChange: boolean;
  /** Whether provider, model or key changed. */
  settingsChanged?: boolean;
};

export type RouterResult =
  | { route: "BYOK"; provider: string; model: string; ready: true }
  | { route: "DEFAULT"; ready: true }
  | { state: "SETUP" | "STOP"; calls: 0 }
  /** The caller drops everything named in `cleared`; this function holds none of it. */
  | { state: "RESET"; active: false; cleared: ["session", "grant", "approval", "key"]; calls: 0 };

const halt = (state: "SETUP" | "STOP"): RouterResult => ({ state, calls: 0 });

export function decideModelRoute(input: RouterInput): RouterResult {
  const { mode, defaultAvailable, keyReady, provider, model, direct } = input;
  // Which of RESET and STOP wins when both changes arrive is not decided by the
  // team yet. RESET comes first only because the spec lists it first; no test fixes it.
  if (input.settingsChanged) {
    return { state: "RESET", active: false, cleared: ["session", "grant", "approval", "key"], calls: 0 };
  }
  if (input.peerChange) return halt("STOP");
  // The visitor's own provider and key play no part on the default route.
  if (mode === "DEFAULT") return defaultAvailable ? { route: "DEFAULT", ready: true } : halt("SETUP");
  if (mode !== "BYOK" || namesUser(provider)) return halt("STOP");
  if (!keyReady || !direct || !provider.trim() || !model.trim()) return halt("SETUP");
  return { route: "BYOK", provider, model, ready: true };
}
