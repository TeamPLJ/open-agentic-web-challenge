import { createDemoConnections } from "../../executor/demo-connections.ts";
import { pageNetwork } from "../../executor/desk-network.ts";
import { createByokChat } from "../byok.ts";
import { publicAgent, runAgent } from "../run-agent.ts";
import { chatPanel } from "./chat-panel.ts";
import { errorPanel } from "./error-panel.ts";
import { lifecycle } from "./lifecycle.ts";
import { investigationPanel } from "./investigation-panel.ts";
import { reportPanel } from "./report-panel.ts";
import { settingsPanel } from "./settings-panel.ts";
import { approvedDevice } from "../../../match/cores.ts";


function investigationScreen(connected: boolean) {
  if (connected) {
    const links = createDemoConnections();
    return investigationPanel(links.sessions, { links, drafts: { siteWindow: links.siteWindow },
      photoDevice: approvedDevice(), useProvider: true });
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
  const chat = createByokChat(network ? publicAgent(network) : runAgent);
  const { session } = chat;
  const investigation = investigationScreen(!!network);
  const draws = [chatPanel, errorPanel, settingsPanel(chat), reportPanel, investigation, lifecycle]
    .map(panel => panel(session, redraw, network));

  function redraw(): void {
    const view = session.view();
    for (const draw of draws) draw(view);
  }
  redraw();
}
main.inert = false;
