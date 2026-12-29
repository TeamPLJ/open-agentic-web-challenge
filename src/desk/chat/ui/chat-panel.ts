import { probeOnly } from "../../../runtime/router/model-profiles.ts";
import { completionsUrl } from "../../../runtime/router/call-byok-model.ts";
import type { HarmType } from "../../eligibility/check-eligibility.ts";
import { element, type Panel } from "./panel.ts";

export type Suggest = (message: string, types: HarmType[]) => void;

export function consultation(suggest?: Suggest): Panel {
  return (session, redraw) => {
    const form = element<HTMLFormElement>("#chat-form");
    const input = element<HTMLTextAreaElement>('[data-testid="chat-input"]');
    const button = element<HTMLButtonElement>('[data-testid="chat-run"]');
    const log = element('[data-testid="chat-reply"]');
    element('[data-agent-check="start"]').addEventListener("click", () => input.focus());

    const review = document.createElement("div");
    review.setAttribute("role", "status");
    review.style.overflowWrap = "anywhere";
    form.before(review);

    let cleared = 0;
    // An unanswered message may contain context intended for the old provider.
    session.onReset(() => {
      cleared++;
      input.value = "";
      button.disabled = false;
    });
    form.addEventListener("reset", () => {
      cleared += 1;
      button.disabled = false;
    });

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (button.disabled) return;
      const message = input.value;
      const startedAt = cleared;
      button.disabled = true;
      let types: HarmType[] = [];
      const sent = session.send(message, hints => { types = hints; });
      redraw();
      const taken = await sent;
      if (cleared !== startedAt) return;
      button.disabled = false;
      // A message that was not answered stays in the box, to be changed and sent again.
      if (taken && suggest) {
        const line = document.createElement("p");
        line.className = "visitor";
        line.textContent = message;
        const turn = document.createElement("div");
        const answer = document.createElement("p");
        answer.textContent = session.view().replies.at(-1) ?? "";
        turn.append(line, answer);
        log.append(turn);
      }
      if (taken) {
        // A new unsent line typed while waiting belongs to the next turn.
        // The submitted turn still contributes its own clues.
        if (input.value === message) input.value = "";
        suggest?.(message, types);
      }
      redraw();
    });

    return (view) => {
      const change = session.pendingChange();
      review.replaceChildren();
      if (button.disabled && !change) review.append("Waiting for your model’s reply…");
      if (change) {
        const description = document.createElement("p");
        let destination: string | undefined;
        try { if (change.provider) destination = completionsUrl(change.provider); } catch { /* Incomplete address. */ }
        description.textContent = destination && probeOnly(destination)
          ? "Allow only a fixed connection test for " + change.model + " at " + destination +
            "? The provider may charge you and forward the test. No messages or case information will be shared."
          : (destination && change.model
          ? "Continue with " + change.model + " at " + destination + (change.recipient ? " via " + change.recipient : "") + "? This provider may charge you and retain requests. "
          : "Save the new model and provider first. ") +
          "Previous messages, reports and request numbers stay here. Only new public messages and, after fresh site permission, " +
          "remaining public targets and lookup outcomes may be shared. Reconnect each site to resume. Nothing is submitted automatically.";
        review.append(description);
        if (change.canConfirm && destination) {
          const confirm = document.createElement("button");
          confirm.type = "button";
          confirm.textContent = "Allow this provider and continue";
          confirm.onclick = async () => {
            if (confirm.disabled || !confirm.isConnected) return;
            confirm.disabled = true;
            const current = cleared;
            await session.confirmChange(change.version);
            if (current === cleared) redraw();
          };
          review.append(confirm);
        } else if (!view.keyHeld) review.append(" Enter a key for these settings.");
      }
      // Only new replies are added, so a screen reader reads each one once.
      if (view.replies.length < log.childElementCount) log.replaceChildren();
      for (const reply of view.replies.slice(log.childElementCount)) {
        const line = document.createElement("p");
        line.textContent = reply;
        log.append(line);
      }
    };
  };
}

export const chatPanel = consultation();
