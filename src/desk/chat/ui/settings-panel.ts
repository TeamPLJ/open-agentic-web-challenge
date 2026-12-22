import type { ChatView } from "../types.ts";
import { element, type Panel } from "./panel.ts";

function status(model: ChatView["model"]): string {
  if (!model) return "No model settings saved yet.";
  return model.ready ? `Model ready (route: ${model.route}).` : "Set up a model to continue.";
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

  // A save started before a clear changes nothing on the screen when it comes back.
  let cleared = 0;
  form.addEventListener("reset", () => {
    cleared += 1;
    button.disabled = false;
    keyLine.textContent = "";
  });

  async function save(): Promise<void> {
    const startedAt = cleared;
    button.disabled = true;
    const saved = session.saveSettings(settings());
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
    void save();
  });

  keyForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const entered = key.value.trim() !== "";
    session.saveKey(key.value);
    key.value = "";
    keyLine.textContent = entered ? "Key held in this tab." : "No key held.";
    // R04 was asked before it could read this key, so it is asked again.
    if (session.view().model) void save();
  });

  return (view) => {
    // A cleared form is back on its first mode.
    showOwn();
    const text = status(view.model);
    if (line.textContent !== text) line.textContent = text;
  };
};
