import { createDemoConnections } from "../../executor/demo-connections.ts";
import { pageNetwork } from "../../executor/desk-network.ts";
import { connectRouter } from "../connect-router.ts";
import { canCallDirectly } from "../provider-checks.ts";
import { publicAgent, runAgent } from "../run-agent.ts";
import { createChatSession } from "../session.ts";
import { chatPanel } from "./chat-panel.ts";
import { errorPanel } from "./error-panel.ts";
import { lifecycle } from "./lifecycle.ts";
import { investigationPanel } from "./investigation-panel.ts";
import { reportPanel } from "./report-panel.ts";
import { settingsPanel } from "./settings-panel.ts";

// No default endpoint is deployed, so there is none to use. `direct` is judged from the address
// alone: whether the provider allows the call is not known until the first message.
const configureModel = connectRouter({ defaultAvailable: false, direct: canCallDirectly });
function investigationScreen(connected: boolean) {
  if (connected) {
    const links = createDemoConnections();
    return investigationPanel(links.sessions, { links, drafts: { siteWindow: links.siteWindow }, useProvider: true });
  }
  // The standalone HTTP chat has no verified HTTPS peers.
  const investigation = investigationPanel(new Map());
  return investigation;
}
const network = await pageNetwork(location).catch(() => null);
const main = document.querySelector("main")!;
if (network === null) {
  main.textContent = "Desk configuration could not be verified. Reload to try again.";
} else {
  const end = document.querySelector<HTMLTimeElement>("#demo-end")!;
  end.textContent = new Date(end.dateTime).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "long" });
  const session = createChatSession({ runAgent: network ? publicAgent(network) : runAgent, configureModel });
  const investigation = investigationScreen(!!network);
  const draws = [chatPanel, errorPanel, settingsPanel, reportPanel, investigation, lifecycle]
    .map(panel => panel(session, redraw, network));

  function redraw(): void {
    const view = session.view();
    for (const draw of draws) draw(view);
  }
  redraw();
}
main.inert = false;
