/** Connects the chat session to R04's decision (`runtime/router`). */

import { decideModelRoute } from "../../runtime/router/decide-model-route.ts";
import { inheritModelRoute } from "../../runtime/router/inherit-model-route.ts";
import { NO_ROUTE } from "./no-route.ts";
import type { ConfigureModel } from "./types.ts";

/** What R04 is told that the visitor does not enter. Neither is checked here. */
export type RouterChecks = {
  /** Whether the default inference service can be used. */
  defaultAvailable?: boolean;
  /** Whether the browser can call the visitor's provider itself, fixed or asked for the address. */
  direct: boolean | ((provider: string) => boolean);
};

export function connectRouter({ defaultAvailable, direct }: RouterChecks): ConfigureModel {
  return ({ settings, readKey, settingsChanged, peerChange }) => {
    const result = decideModelRoute({
      mode: settings.mode,
      defaultAvailable,
      direct: typeof direct === "function" ? direct(settings.provider ?? "") : direct,
      keyReady: settings.mode === "BYOK" && !peerChange && !settingsChanged && Boolean(readKey()?.trim()),
      provider: settings.provider ?? "",
      model: settings.model ?? "",
      peerChange,
      settingsChanged,
    });
    // The route goes on to R05 as R04 decided it. No result of R04 holds the key.
    return "route" in result ? inheritModelRoute(result) : { ...NO_ROUTE, state: result.state };
  };
}
