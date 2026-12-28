import { router } from "../../../runtime/router/model-profiles.ts";
import { deskDestination } from "../byok.ts";
import type { ByokChat } from "../byok.ts";
import { stopText } from "../messages.ts";
import { providerNote, verifiedPresets, type ProviderPreset } from "../provider-checks.ts";
import { element, type Panel } from "./panel.ts";

export function settingsPanel(chat: ByokChat, presets: readonly ProviderPreset[] = verifiedPresets): Panel {
  return (session, redraw) => {
    const form = element<HTMLFormElement>("#key-form");
    const choice = element<HTMLSelectElement>("#provider-choice");
    const provider = element<HTMLInputElement>("#model-provider");
    const name = element<HTMLInputElement>("#model-name");
    const recipient = element<HTMLInputElement>("#model-recipient");
    const field = element("#recipient-field");
    const key = element<HTMLInputElement>('[data-agent-check="key"]');
    const button = element<HTMLButtonElement>('[data-agent-check="key-save"]');
    const note = element("#provider-note");
    const destination = element("#destination");
    const keyLine = element("#key-status");
    const line = element("#model-status");
    for (const preset of presets) choice.add(new Option(preset.name, preset.name));

    let origin: "PRESET" | "TYPED" | undefined;
    let originalAddress = "";
    let untouched = true;
    let keyEdited = false;
    let preview: ReturnType<ByokChat["review"]>;
    let revision = 0;
    function review() {
      revision++;
      button.disabled = false;
      if (provider.value !== originalAddress) {
        key.value = "";
        originalAddress = provider.value;
        untouched = false;
        choice.value = "";
        origin = undefined;
      }
      field.hidden = deskDestination(provider.value.trim()) !== router;
      if (field.hidden) recipient.value = "";
      preview = chat.review(provider.value.trim(), name.value.trim(), origin, key.value, recipient.value.trim() || undefined);
      note.textContent = providerNote(provider.value);
      destination.textContent = preview ? `Key destination: ${preview.destination} · Model: ${preview.model}` +
          (preview.recipient ? " · Messages forwarded only to " + preview.recipient : "")
        : "Enter an external HTTPS base URL and model. Do not include credentials, query parameters or /chat/completions.";
      redraw();
    }

    choice.addEventListener("change", () => {
      const preset = presets.find(item => item.name === choice.value);
      const first = untouched && keyEdited && !originalAddress && !provider.value && !name.value &&
        !preview && !session.view().keyHeld && preset?.provider.startsWith("https://");
      if (!first) key.value = "";
      untouched = false;
      provider.value = preset?.provider ?? "";
      name.value = preset?.model ?? "";
      originalAddress = provider.value;
      origin = preset ? "PRESET" : undefined;
      review();
    });
    provider.addEventListener("input", event => {
      choice.value = "";
      if (provider.value !== originalAddress) key.value = "";
      untouched = false;
      originalAddress = provider.value;
      origin = event.isTrusted ? "TYPED" : undefined;
      review();
    });
    name.addEventListener("input", () => {
      untouched = false;
      choice.value = "";
      // Editing only the model never turns a preset address into a typed one.
      review();
    });
    recipient.addEventListener("input", review);
    key.addEventListener("input", () => {
      keyEdited = true;
      review();
    });
    form.addEventListener("reset", () => {
      revision++;
      button.disabled = false;
      untouched = true;
      keyEdited = false;
      origin = preview = undefined;
      originalAddress = "";
      field.hidden = true;
      note.textContent = destination.textContent = keyLine.textContent = "";
    });

    form.addEventListener("submit", async event => {
      event.preventDefault();
      if (button.disabled) return;
      // Autofill or script changes without an input event were never displayed for consent.
      if (key.value.trim() && (!preview || preview.provider !== provider.value.trim() ||
          preview.model !== name.value.trim() || (preview.recipient ?? "") !== recipient.value.trim())) {
        review();
        session.showState({ state: "SETUP" });
        redraw();
        return;
      }
      const started = revision;
      button.disabled = true;
      const saving = chat.save(preview, key.value);
      key.value = "";
      preview = undefined;
      redraw();
      await saving;
      if (started !== revision) return;
      button.disabled = false;
      redraw();
    });

    return view => {
      keyLine.textContent = view.keyHeld ? "Key held in this tab." : "No key held.";
      line.textContent = view.model?.ready ? "Settings saved. Send a message to use this provider."
        : stopText("SETUP");
    };
  };
}
