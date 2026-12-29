import { isLocal, router } from "../../../runtime/router/model-profiles.ts";
import { deskDestination } from "../byok.ts";
import type { ByokChat } from "../byok.ts";
import { modelHints } from "./error-panel.ts";
import { stopText } from "../messages.ts";
import { disclosure, candidates, type ProviderPreset } from "../provider-checks.ts";
import { element, type Panel } from "./panel.ts";

export function settingsPanel(chat: ByokChat, presets: readonly ProviderPreset[] = candidates): Panel {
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
    const error = element("#key-error");
    const probe = element<HTMLButtonElement>("#test-model");
    const cancel = element<HTMLButtonElement>("#cancel-model-test");
    const result = element("#test-result");
    const testBox = element("#connection-test");
    const target = element("#test-target");
    for (const preset of presets) choice.add(new Option(preset.name, preset.name));

    let origin: "PRESET" | "TYPED" | undefined;
    let originalAddress = "";
    let untouched = true;
    let keyEdited = false;
    let preview: ReturnType<ByokChat["review"]>;
    let revision = 0;
    let testing: AbortController | undefined;
    function resetTest() {
      testing?.abort();
      testing = undefined;
      result.textContent = "";
      cancel.hidden = true;
    }
    session.onReset(resetTest);
    function keyError(message = "") {
      key.setAttribute("aria-invalid", String(!!message));
      error.hidden = !message;
      error.textContent = message;
    }
    function layout() {
      const base = provider.value.trim();
      const local = isLocal(base);
      key.required = !local;
      element('label[for="model-key"]').textContent = local ? "Server token (optional)" : "API key";
      button.textContent = local ? "Confirm local connection" : "Confirm and save key";
      field.hidden = deskDestination(base) !== router;
      recipient.required = !field.hidden;
      if (field.hidden) recipient.value = "";
      note.textContent = disclosure(base);
    }
    function review() {
      keyError();
      resetTest();
      revision++;
      button.disabled = false;
      if (provider.value !== originalAddress) {
        key.value = "";
        originalAddress = provider.value;
        untouched = false;
        choice.value = "";
        origin = undefined;
      }
      layout();
      preview = chat.review(provider.value.trim(), name.value.trim(), origin, key.value, recipient.value.trim() || undefined);

      destination.textContent = preview ? `Key destination: ${preview.destination} · Model: ${preview.model}` +
          (preview.recipient ? " · Messages forwarded only to " + preview.recipient : "")
        : isLocal(provider.value.trim()) ? "Enter the ID of a model installed on your server."
        : recipient.required ? "Specify one upstream provider slug and a fixed publisher/model ID."
        : "Enter an external HTTPS base URL and model. Do not include credentials, query parameters or /chat/completions.";
      redraw();
    }

    choice.addEventListener("change", () => {
      const preset = presets.find(item => item.name === choice.value);
      const first = untouched && keyEdited && !originalAddress && !provider.value && !name.value &&
        !preview && !recipient.value && !session.view().keyHeld;
      if (!first || !preset?.provider.startsWith("https://") || deskDestination(preset.provider) === router) key.value = "";
      recipient.value = "";
      untouched = false;
      provider.value = preset?.provider ?? "";
      name.value = preset?.model ?? "";
      originalAddress = provider.value;
      origin = preset ? "PRESET" : undefined;
      review();
    });
    provider.addEventListener("input", event => {
      choice.value = "";
      if (provider.value !== originalAddress) key.value = recipient.value = "";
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
      resetTest();
      keyError();
      field.hidden = true;
      key.required = true;
      recipient.required = false;
      element('label[for="model-key"]').textContent = "API key";
      button.textContent = "Confirm and save key";
      note.textContent = destination.textContent = keyLine.textContent = "";
    });

    form.addEventListener("submit", async event => {
      event.preventDefault();
      if (button.disabled) return;
      const local = isLocal(provider.value.trim());
      if (/\s/u.test(key.value.trim())) {
        keyError("Remove spaces inside the key or paste it again. Nothing was saved.");
        key.focus();
        return;
      }
      if (!local && !key.value.trim()) keyError("Enter the key for the selected provider. Spaces alone won’t work.");
      // Autofill or script changes without an input event were never displayed for consent.
      if ((key.value.trim() || local) && (!preview || preview.provider !== provider.value.trim() ||
          preview.model !== name.value.trim() || (preview.recipient ?? "") !== recipient.value.trim())) {
        review();
        session.showState({ state: "SETUP" });
        redraw();
        return;
      }
      untouched = false;
      resetTest();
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

    cancel.addEventListener("click", () => {
      if (!testing) return;
      resetTest();
      result.textContent = "Test cancelled. A request already sent may still be billed.";
      redraw();
    });
    probe.addEventListener("click", async () => {
      if (testing || !session.view().model?.ready || session.pendingChange()) return;
      const controller = testing = new AbortController();
      const timer = setTimeout(() => controller.abort(), 30_000);
      probe.disabled = true;
      cancel.hidden = false;
      result.textContent = "Testing the saved connection…";
      try {
        const ok = await chat.testConnection(controller.signal);
        if (testing !== controller) return;
        const failure = session.view().modelFailure;
        result.textContent = ok ? "Chat completion received. Tools and investigations still need separate tests."
          : controller.signal.aborted ? "Test timed out. Check the provider before retrying."
          : failure ? modelHints[failure.kind]
          : "No usable reply. Check the endpoint, model permissions, credentials and browser access.";
      } finally {
        clearTimeout(timer);
        if (testing === controller) { testing = undefined; redraw(); }
      }
    });

    return view => {
      probe.disabled = !!testing || !view.model?.ready || !!session.pendingChange();
      testBox.hidden = !view.model?.ready && !result.textContent;
      target.textContent = view.recipient ?? "the saved model";
      cancel.hidden = !testing;
      keyLine.textContent = view.keyHeld ? "Key held in this tab." : "No key held.";
      line.textContent = view.caseAllowed === false ? "Settings saved for the connection test only. Choose a different provider for a case."
        : view.model?.ready ? "Settings saved. Send a message to use this provider."
        : session.pendingChange()?.canConfirm ? "Confirm the provider change below to continue."
        : stopText("SETUP");
    };
  };
}
