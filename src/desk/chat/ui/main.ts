import { createChatSession } from "../session.ts";
import { chatPanel } from "./chat-panel.ts";
import { errorPanel } from "./error-panel.ts";
import { runAgent } from "./fake-agent.ts";
import { configureModel } from "./fake-router.ts";
import { lifecycle } from "./lifecycle.ts";
import { reportPanel } from "./report-panel.ts";
import { settingsPanel } from "./settings-panel.ts";

const session = createChatSession({ runAgent, configureModel });
const draws = [chatPanel, errorPanel, settingsPanel, reportPanel, lifecycle].map((panel) => panel(session, redraw));

function redraw(): void {
  const view = session.view();
  for (const draw of draws) draw(view);
}

redraw();
