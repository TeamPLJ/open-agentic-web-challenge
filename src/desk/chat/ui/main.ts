import { connectRouter } from "../connect-router.ts";
import { createChatSession } from "../session.ts";
import { chatPanel } from "./chat-panel.ts";
import { errorPanel } from "./error-panel.ts";
import { runAgent } from "./fake-agent.ts";
import { lifecycle } from "./lifecycle.ts";
import { investigationPanel } from "./investigation-panel.ts";
import { reportPanel } from "./report-panel.ts";
import { settingsPanel } from "./settings-panel.ts";

// Demo values, checked by nobody: no default endpoint is deployed yet and the fake agent
// calls no model. Before a real one is connected, both have to come from a real check.
const configureModel = connectRouter({ defaultAvailable: true, direct: true });
const session = createChatSession({ runAgent, configureModel });
const investigation = investigationPanel(new Map());
const draws = [chatPanel, errorPanel, settingsPanel, reportPanel, investigation, lifecycle].map((panel) => panel(session, redraw));

function redraw(): void {
  const view = session.view();
  for (const draw of draws) draw(view);
}

redraw();
