/** Connects the chat session to R04's decision (`runtime/router`). */

import { decideModelRoute } from "../../runtime/router/decide-model-route.ts";
import type { ConfigureModel } from "./types.ts";

/** What R04 is told that the visitor does not enter. Neither is checked here. */
export type RouterChecks = {
  /** Whether the default inference service can be used. */
  defaultAvailable: boolean;
  /** Whether the browser can call the visitor's provider itself. */
  direct: boolean;
};

export function connectRouter({ defaultAvailable, direct }: RouterChecks): ConfigureModel {
  return ({ settings, readKey, settingsChanged }) => {
    const result = decideModelRoute({
      mode: settings.mode,
      defaultAvailable,
      direct,
      keyReady: Boolean(readKey()),
      provider: settings.provider ?? "",
      model: settings.model ?? "",
      // The desk takes no router or key settings from a peer site.
      peerChange: false,
      settingsChanged,
    });
    return "route" in result
      ? { route: result.route, ready: result.ready }
      : { route: "none", ready: false, state: result.state };
  };
}
