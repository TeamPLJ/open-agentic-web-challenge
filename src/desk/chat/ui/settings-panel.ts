import { stopText } from "../messages.ts";
import type { ChatView } from "../types.ts";
import { element, type Panel } from "./panel.ts";

function status(model: ChatView["model"]): string {
  if (!model) return "No model settings saved yet.";
  return model.ready ? `Model ready (route: ${model.route}).` : stopText("SETUP");
}

export const settingsPanel: Panel = (session, redraw) => {
  const form = element<HTMLFormElement>("#settings-form");
  const mode = element<HTMLSelectElement>("#model-mode");
  const own = element<HTMLFieldSetElement>("#own-model");
  const provider = element<HTMLInputElement>("#model-provider");
  const name = element<HTMLInputElement>("#model-name");
  const button = element<HTMLButtonElement>("#settings-save");
  const line = element("#model-status");
  const keyForm = element<HTMLFormElement>("#key-form");
  const key = element<HTMLInputElement>('[data-agent-check="key"]');
  const keyLine = element("#key-status");

  // A blank field is left out; R04 answers SETUP for what is missing.
  const settings = () => ({
    mode: mode.value,
    ...(mode.value === "BYOK" && provider.value.trim() && { provider: provider.value.trim() }),
    ...(mode.value === "BYOK" && name.value.trim() && { model: name.value.trim() }),
  });

  const showKey = (text: string) => {
    if (keyLine.textContent !== text) keyLine.textContent = text;
  };

  // A save started before a clear changes nothing on the screen when it comes back.
  let cleared = 0;
  form.addEventListener("reset", () => {
    cleared += 1;
    button.disabled = false;
    keyLine.textContent = "";
  });

  /** Shows the screen while R04 is asked, and again once it has answered. */
  async function wait(saved: Promise<void>): Promise<void> {
    const startedAt = cleared;
    button.disabled = true;
    redraw();
    await saved;
    if (cleared !== startedAt) return;
    button.disabled = false;
    redraw();
  }

  const showOwn = () => {
    own.hidden = own.disabled = mode.value !== "BYOK";
  };
  mode.addEventListener("change", showOwn);
  showOwn();

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    void wait(session.saveSettings(settings()));
  });

  keyForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const entered = key.value.trim() !== "";
    const asked = session.saveKey(key.value);
    key.value = "";
    if (!entered) showKey("No key held.");
    void wait(asked);
  });

  return (view) => {
    // A cleared form is back on its first mode.
    showOwn();
    // The session drops a key when the provider changes, so the line follows it.
    if (view.keyHeld) showKey("Key held in this tab.");
    else if (keyLine.textContent === "Key held in this tab.") showKey("No key held.");
    const text = status(view.model);
    if (line.textContent !== text) line.textContent = text;
  };
};
