import { element, type Panel } from "./panel.ts";

export const chatPanel: Panel = (session, redraw) => {
  const form = element<HTMLFormElement>("#chat-form");
  const input = element<HTMLTextAreaElement>('[data-testid="chat-input"]');
  const button = element<HTMLButtonElement>('[data-testid="chat-run"]');
  const log = element('[data-testid="chat-reply"]');
  element('[data-agent-check="start"]').addEventListener("click", () => input.focus());

  // A message sent before a clear changes nothing on the screen when it comes back.
  let cleared = 0;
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
    const sent = session.send(message);
    redraw();
    const taken = await sent;
    if (cleared !== startedAt) return;
    button.disabled = false;
    // A message that was not answered stays in the box, to be changed and sent again.
    if (taken && input.value === message) input.value = "";
    redraw();
  });

  return (view) => {
    // Only new replies are added, so a screen reader reads each one once.
    if (view.replies.length < log.childElementCount) log.replaceChildren();
    for (const reply of view.replies.slice(log.childElementCount)) {
      const line = document.createElement("p");
      line.textContent = reply;
      log.append(line);
    }
  };
};
