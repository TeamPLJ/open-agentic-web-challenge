import type { Site } from "../../../platform/common.ts";
import type { DemoConnections } from "../../executor/demo-connections.ts";
import { siteOrigin } from "../../executor/public-lookup.ts";

const names = { SOCIAL: "Weave", VIDEO: "Frame" };

/** The click itself opens exactly one window. No model response or change
 * notification can open a popup, grant status access or approve a write. */
export function connectionControl(links: DemoConnections, site: Site, lookup?: () => void) {
  const line = document.createElement("span");
  const state = links.state(site);
  line.dataset.connectionState = state ?? "new";
  const name = names[site];
  const action = document.createElement("button");
  action.type = "button";
  if (lookup && state !== "waiting") action.className = "connect-site";
  const login = links.sessions.get(site);
  const waiting = state === "waiting";
  const disconnect = waiting || (login && !lookup);
  if (waiting) action.className = "cancel-connection";
  if (disconnect) {
    line.textContent = waiting ? "Waiting for a viewer login in the " + name + " window. " :
      name + " connected as " + login!.account + ". ";
    action.textContent = waiting ? "Cancel " + name + " connection" : "Disconnect " + name;
  } else {
    line.textContent = state === "blocked" ? "Window blocked. Allow popups and try again. " :
      state === "ended" ? "Confirm your viewer account again. " : "";
    if (!lookup) line.append("Allow a login check on " + siteOrigin(site) + ". ");
    action.dataset.connection = state==="ended" || login ? "renew" : "new";
    action.dataset.site=site;
    action.textContent = (state === "ended" || login ? "Reconnect " : "Connect ") + name;
  }
  action.onclick = () => {
    if (!action.isConnected) return;
    if (disconnect) links.disconnect(site, waiting ? "cancelled" : "withdrawn");
    else if (lookup) lookup();
    else links.open(site, "login");
  };
  line.append(action);
  return line;
}
