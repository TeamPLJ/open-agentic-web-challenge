import { bases, isLocal, otariMode, otariAutoModel, otariFixedModel, probeOnly, router } from "../../../runtime/router/model-profiles.ts";
import { deskDestination, developmentProviders } from "../byok.ts";
import type { ByokChat } from "../byok.ts";
import { modelHints } from "./error-panel.ts";
import { providerPolicy, policyDate, dataScope, candidates, verifiedPresets, type ProviderPreset } from "../provider-checks.ts";
import { element, type Panel } from "./panel.ts";

export function settingsPanel(chat: ByokChat, presets: readonly ProviderPreset[] = candidates): Panel {
  return (session, redraw) => {
    const form = element<HTMLFormElement>("#key-form");
    const choice = element<HTMLSelectElement>("#provider-choice");
    const region = element<HTMLSelectElement>("#otari-region");
    const routing = element<HTMLSelectElement>("#otari-mode");
    const auto = element<HTMLInputElement>("#auto-consent");
    const selectedMode = () => choice.value === bases.otari && (routing.value === "auto" || routing.value === "fixed")
      ? routing.value : undefined;
    const selectedBase = () => choice.value === bases.otari && region.value === "eu" ? bases.eu : choice.value;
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
    const testBox = element<HTMLDetailsElement>("#connection-test");
    const target = element("#test-target");
    const summary = element("#model-summary");
    const idLine = element("#model-line");
    const modelEntry = element("#model-entry");
    const restore = element<HTMLButtonElement>("#reset-model");
    const cancelEdit = element<HTMLButtonElement>("#cancel-model-edit");
    const edit = element<HTMLButtonElement>("#edit-model");
    const conditions=element("#google-conditions");
    const googleUse=element<HTMLSelectElement>("#google-use");
    const eligible=()=>conditions.hidden || googleUse.value==="eligible";
    googleUse.onchange=()=>review();
    const consent = element<HTMLInputElement>("#provider-consent");
    const consentNotice = element("#consent-notice");
    const consentTarget = element("#consent-target");
    const consentError = element("#consent-error");
    const consentStatus = element("#consent-status");
    element("#chat-scope").textContent = dataScope;
    const setup=element<HTMLDetailsElement>("#setup");
    const change=element<HTMLButtonElement>("#change-provider");
    const cancelComparison=element<HTMLButtonElement>("#cancel-comparison");
    const stop=element<HTMLButtonElement>("#disconnect-provider");
    const firstByURL = new Map<string, ProviderPreset>();
    const labels = new Map<string, string>();
    for (const preset of presets) {
      if (!developmentProviders && !deskDestination(preset.provider, true)) continue;
      if (firstByURL.has(preset.provider)) continue;
      firstByURL.set(preset.provider, preset);
      const label = preset.provider === "https://api.openai.com/v1" ? "OpenAI" : preset.name;
      labels.set(preset.provider, label.split(" · ")[0]);
      if (preset.provider !== bases.eu)
        choice.add(new Option(label, preset.provider), developmentProviders ? choice.length - 1 : choice.length);
    }

    function selectedPreset() {
      const preset = firstByURL.get(selectedBase());
      return preset && selectedMode() === "auto" ? { ...preset, model: otariAutoModel } : preset;
    }

    const connected = () => !!session.view().model?.ready && !session.pendingChange();
    // What the current connection uses. An unsaved edit never changes this.
    let linked: (NonNullable<ReturnType<ByokChat["inspect"]>> & {host:string; selection:string; qualification:string; byCheckbox:boolean}) | undefined;
    let comparing=false;
    let reconnectFrom: typeof linked;
    const sameRecipient = (next: typeof preview) => !!reconnectFrom && !!next &&
      next.destination === reconnectFrom.destination && next.model === reconnectFrom.model &&
      next.mode === reconnectFrom.mode && next.recipient === reconnectFrom.recipient;

    // Editing starts from the value on screen, which may be the visitor's own
    // model. Cancel returns to it. The provider's default is a separate choice.
    let editing = false;
    let beforeEdit = "";
    function presentModel(preset?: ProviderPreset, open = false) {
      const custom = developmentProviders && choice.value === "custom";
      element("#otari-area").hidden = choice.value !== bases.otari;
      element("#setup-fields").hidden = element("#setup-confirm").hidden = !choice.value;
      editing = open && !!preset?.model;
      element("#custom-address").hidden = !custom;
      idLine.hidden = !preset?.model || editing;
      element("#model-id").textContent = preset?.model && !editing ? name.value : "";
      modelEntry.hidden = !custom && (!preset || (!!preset.model && !editing));
      cancelEdit.hidden = !editing;
      offerDefault();
    }
    function offerDefault() {
      const preset = selectedPreset();
      restore.hidden = !editing || !preset?.model || name.value.trim() === preset.model;
    }
    edit.onclick = () => {
      beforeEdit = name.value;
      presentModel(selectedPreset(), true);
      name.focus();
      name.select();
    };
    cancelEdit.onclick = () => {
      if (!editing) return;
      const changed = name.value !== beforeEdit;
      if (changed && selectedMode()) key.value = "";
      name.value = beforeEdit;
      presentModel(selectedPreset());
      // A live connection was never touched, so there is nothing to review.
      if (changed) review();
      edit.focus();
    };
    restore.onclick = () => {
      const preset = selectedPreset();
      if (!editing || !preset?.model) return;
      if (selectedMode()) key.value = "";
      name.value = preset.model;
      offerDefault();
      review();
      name.focus();
    };

    let origin: "PRESET" | "TYPED" | undefined;
    let originalAddress = "";
    let preview: ReturnType<ByokChat["review"]>;
    let revision = 0;
    let testing: AbortController | undefined;
    function resetTest() {
      testing?.abort();
      testing = undefined;

      result.textContent = "";
      cancel.hidden = true;
    }
    session.onReset(() => { testBox.open = false; resetTest(); });
    function keyError(message = "") {
      key.setAttribute("aria-invalid", String(!!message));
      error.hidden = !message;
      error.textContent = message;
    }

    // Consent covers one displayed provider, model and forwarding recipient.
    // It lives only here and is never restored for another connection.
    let agreed: string | undefined;
    let sameKey: (() => boolean) | undefined;
    let firstChoice = true;
    let direct: (() => boolean) | undefined;
    let switched = false;
    const scope = () => JSON.stringify([choice.value, selectedBase(), selectedMode(), auto.checked, origin, provider.value.trim(), name.value.trim(), recipient.value.trim(), googleUse.value]);
    function clearConsent() {
      direct = undefined;
      agreed = sameKey = undefined;
      consent.checked = false;
      auto.checked = false;
    }
    function showConsentError(message = "") {
      consent.setAttribute("aria-invalid", String(!!message));
      consentError.hidden = !message;
      consentError.textContent = message;
    }
    function describeConsent() {
      // A verified direct preset can ask for consent on the button itself.
      // Changes, custom routes and providers with extra conditions keep the checkbox.
      element("#auto-check").hidden = selectedMode() !== "auto";
      const simple = !linked && !comparing && !reconnectFrom && origin === "PRESET" &&
        choice.value === provider.value && conditions.hidden && field.hidden &&
        verifiedPresets.some(p => p.provider === choice.value && p.model === name.value &&
          !isLocal(p.provider) && !probeOnly(p.provider + "/chat/completions"));
      element("#consent-check").hidden = simple;
      consent.disabled = simple || !preview || !eligible();
      button.type = simple ? "button" : "submit";
      button.setAttribute("aria-describedby", simple ? "destination billing consent-notice consent-stop" : "destination billing");
      if (simple) {
        const shown = scope();
        const entered = key.value;
        direct = () => scope() === shown && entered === key.value;
        button.textContent = "I agree and save my " + labels.get(choice.value) + " key in this tab";
      }
      element("#google-limit").textContent=eligible() ? "" :
        "Gemini is unavailable until you meet the developer, age, region and billing requirements. You can choose another provider.";
      if (!preview) {
        consentTarget.textContent = "this provider";
        consentNotice.textContent = "Choose a provider and model to see who receives your messages.";
        return;
      }
      const { host } = new URL(preview.destination);
      const label = choice.value ? labels.get(choice.value) : undefined;
      const who = label ? label + " (" + host + ")" : host;
      consentTarget.textContent = preview.mode === "fixed" ? who + " and " + preview.model.split(":")[0] :
        preview.mode === "auto" ? who + " and providers selected by Otari" : preview.recipient ? who + " and " + preview.recipient : who;
      consentNotice.textContent = probeOnly(preview.destination, preview.model)
        ? "Only a fixed connection test can go to " + who + ". Chat is unavailable with this provider. It may charge you and keep a record of the test."
        : "Allow "+consentTarget.textContent+" to use "+preview.model+
          " for chat and this case’s investigation. Your full messages, including any sensitive details, selected requests and the public information listed above may be sent automatically during this work. Charges may apply. Connecting a site, comparing photos, preparing reports and sending each report still require separate permission.";
    }
    auto.addEventListener("change", () => {
      consent.checked = false;
      agreed = sameKey = undefined;
      showConsentError();
    });
    consent.addEventListener("change", () => {
      showConsentError();
      if (consent.checked) {
        agreed = scope();
        const entered = key.value;
        sameKey = () => entered === key.value;
        consentStatus.textContent = "";
        return;
      }
      clearConsent();
    });

    function displaySaved() {
      if (!linked) return;
      const saved=linked;
      comparing=false;
      key.value="";
      choice.value=saved.selection;
      routing.value=saved.mode ?? "fixed";
      region.value=saved.provider === bases.eu ? "eu" : "default";
      provider.value=originalAddress=saved.provider;
      name.value=saved.model;
      recipient.value=saved.recipient??"";
      googleUse.value=saved.qualification;
      origin=saved.origin==="PRESET" || saved.origin==="TYPED" ? saved.origin : undefined;
      presentModel(selectedPreset());
      preview=saved;
      layout();
      clearConsent();
      auto.checked = saved.mode === "auto";
      consent.checked = saved.byCheckbox;
      describeConsent();
      showConsentError();
      keyError();
      destination.textContent=saved.destination;
    }
    function cancelChanges() {
      if (!comparing || !linked || button.disabled) return;
      revision++;
      displaySaved();
      redraw();
      if (setup.open) change.focus();
    }
    cancelComparison.onclick=cancelChanges;
    setup.addEventListener("toggle",()=>{if (!setup.open) cancelChanges();});
    change.onclick=()=>{
      if (!linked || button.disabled || !connected()) return;
      displaySaved();
      comparing=true;
      review();
      choice.focus();
    };
    stop.onclick=()=>{
      if (!linked || button.disabled) return;
      resetTest();
      comparing=false;
      linked=undefined;
      clearConsent();
      key.value="";
      chat.disconnect();
      review();
      consentStatus.textContent="AI disconnected. Previous site permissions ended. Messages already sent cannot be recalled.";
      setup.open=true;
      choice.focus();
    };

    function layout() {
      const base = provider.value.trim();
      const local = isLocal(base);
      key.required = !local;
      element('label[for="model-key"]').textContent = local ? "Server token (optional)" : "API key";
      const route=deskDestination(base,true);
      element("#otari-format").textContent = selectedMode() === "auto"
        ? "Use a catalog ID such as "+otariAutoModel+". The provider can change between requests."
        : "Use provider:model, for example "+otariFixedModel+". Check model availability with Otari.";
      const requiresGoogle=!!route && new URL(route).hostname==="generativelanguage.googleapis.com";
      conditions.hidden=!requiresGoogle;
      if (!requiresGoogle) googleUse.value="";
      button.textContent = route && probeOnly(route, name.value.trim()) ? "Agree and save for testing" :
        comparing ? "Agree and switch" : "Agree and connect";
      field.hidden = deskDestination(base) !== router;
      recipient.required = !field.hidden;
      if (field.hidden) recipient.value = "";
      const entered=key.value.trim();
      const target=entered && [base,name.value,recipient.value].some(v=>v.includes(entered))
        ? undefined : deskDestination(base,true);
      const more=element<HTMLDetailsElement>("#provider-policy");
      const sources=element("#policy-sources");
      sources.replaceChildren();
      note.replaceChildren();
      more.hidden=!target;
      if (!target) { more.open=false; return; }
      const who=recipient.value.trim();
      const policy=providerPolicy(target,who,name.value.trim());
      const paragraph=(text:string)=>{
        const p=document.createElement("p");p.textContent=text;return p;
      };
      const heading=document.createElement("strong");
      heading.textContent=target;
      note.append(heading,paragraph(policy.main),
        paragraph("Fees may apply. Your rates and contract are unverified. Use fictional material only. Keep credentials and real private information out of chat."));
      if (!probeOnly(target, name.value.trim())) note.append(paragraph(dataScope));
      sources.append(paragraph(policy.detail),paragraph("Stopping access prevents future sends. It cannot erase copies already sent. Reviewed "+policyDate+"."));
      for (const [title,url] of policy.sources) {
        const link=document.createElement("a");
        link.textContent=title;
        link.href=url;
        link.target="_blank";
        link.rel="noopener noreferrer";
        sources.append(link);
      }
    }
    function review() {
      testBox.open = false;
      keyError();
      showConsentError();
      consentStatus.textContent = "";
      resetTest();
      revision++;
      button.disabled = false;
      if (provider.value !== originalAddress) {
        key.value = "";
        originalAddress = provider.value;
        choice.value = "custom";
        presentModel();
        origin = undefined;
      }
      layout();
      preview = choice.value ? chat.inspect(provider.value.trim(), name.value.trim(), origin, key.value, recipient.value.trim() || undefined, selectedMode()) : undefined;
      clearConsent();
      describeConsent();

      destination.textContent = preview ? `Key destination: ${preview.destination}` +
          (preview.recipient ? " · Messages forwarded only to " + preview.recipient : "")
        : selectedMode() ? "Enter a model ID that matches the selected routing format."
        : isLocal(provider.value.trim()) ? "Enter the ID of a model installed on your server."
        : recipient.required ? "Specify one upstream provider slug and a fixed publisher/model ID."
        : "Enter an external HTTPS base URL and model. Do not include credentials, query parameters or /chat/completions.";
      redraw();
    }

    function changeRoute() {
      const preset = selectedPreset();
      // Only the first choice can claim an unassigned key. Switching providers,
      // including from a blank custom address, always discards the old value.
      if (!firstChoice || linked || !preset || !verifiedPresets.includes(preset)) key.value = "";
      firstChoice = false;
      recipient.value = "";
      provider.value = preset?.provider ?? "";
      name.value = preset?.model ?? "";
      originalAddress = provider.value;
      origin = preset ? "PRESET" : undefined;
      presentModel(preset);
      review();
    }
    choice.addEventListener("change", () => {
      routing.value = "fixed";
      region.value = "default";
      changeRoute();
    });
    routing.addEventListener("change", changeRoute);
    region.addEventListener("change", changeRoute);
    provider.addEventListener("input", event => {
      firstChoice = false;
      choice.value = "custom";
      presentModel();
      if (provider.value !== originalAddress) key.value = recipient.value = "";
      originalAddress = provider.value;
      origin = event.isTrusted ? "TYPED" : undefined;
      review();
    });
    name.addEventListener("input", () => {
      if (selectedMode()) key.value = "";
      offerDefault();
      // While connected, a listed provider keeps its saved model until the
      // visitor enters a key for the new one. Cancel can still undo the edit.

      // Editing only the model never turns a preset address into a typed one.
      review();
    });
    recipient.addEventListener("input", review);
    key.addEventListener("input", () => {

      review();
    });
    form.addEventListener("reset", () => {
      revision++;
      button.disabled = form.inert = switched = false;
      comparing=false;
      choice.value = "";
      firstChoice = true;
      presentModel();
      element("#change-notice").hidden = true;

      origin = preview = linked = reconnectFrom = undefined;
      originalAddress = beforeEdit = "";
      clearConsent();
      showConsentError();
      consentStatus.textContent = "";
      describeConsent();
      resetTest();
      keyError();
      testBox.open = false;
      field.hidden = true;
      key.required = true;
      recipient.required = false;
      element('label[for="model-key"]').textContent = "API key";
      button.textContent = "Agree and connect";
      googleUse.value=""; conditions.hidden=true;
      note.textContent = destination.textContent = keyLine.textContent = "";
      element("#provider-policy").hidden=true;
      element("#policy-sources").replaceChildren();
    });

    // Enter in the password field and programmatic form submission never signal consent.
    button.addEventListener("click", event => {
      if (button.type === "button" && event.isTrusted) void save(event, true);
    });
    form.addEventListener("submit", event => {
      event.preventDefault();
      if (button.type !== "button") void save(event, false);
    });
    async function save(event: Event, explicit: boolean) {
      event.preventDefault();
      if (button.disabled || !choice.value || (linked && !comparing)) return;
      if (choice.value === bases.otari && (selectedBase() !== provider.value ||
          !["default", "eu"].includes(region.value) || !selectedMode() ||
          selectedMode() !== otariMode(name.value.trim()) ||
          (preview && (preview.mode !== selectedMode() || preview.model !== name.value.trim())))) {
        changeRoute();
        showConsentError("Check the Otari region, routing and model format. Enter a fresh key.");
        return;
      }
      const local = isLocal(provider.value.trim());
      if (key.value.trim() && !/^[!-~]+$/.test(key.value.trim())) {
        keyError("Remove spaces inside the key or paste it again. Nothing was saved.");
        key.focus();
        return;
      }
      if (!local && !key.value.trim()) {
        keyError("Enter the key for the selected provider. Spaces alone won’t work.");
        key.focus();
        return;
      }
      // Autofill or script changes without an input event were never displayed for consent.
      if (!preview || preview.provider !== provider.value.trim() ||
          preview.model !== name.value.trim() || (preview.recipient ?? "") !== recipient.value.trim()) {
        review();
        session.showState({ state: "SETUP" });
        redraw();
        return;
      }
      if (!eligible()) {
        clearConsent();
        googleUse.focus();
        return;
      }
      if (preview.mode === "auto" && !auto.checked) {
        showConsentError("Confirm automatic provider selection before connecting.");
        auto.focus();
        return;
      }
      if (explicit ? !direct?.() : !consent.checked || agreed !== scope() || !sameKey?.()) {
        clearConsent();
        if (explicit) {
          review();
          showConsentError("Settings changed. Review them again. Nothing was saved or sent.");
          return;
        }
        showConsentError("Select the checkbox to connect. Nothing was saved or sent.");
        consent.focus();
        return;
      }
      resetTest();
      const started = revision;
      button.disabled = form.inert = true;
      const replacing = comparing || !!session.pendingChange() || !!reconnectFrom;
      // A route reset clears the form. Restore only the separate composer,
      // never an earlier answer, edit, permission or failed request.
      const composer = reconnectFrom ? element<HTMLTextAreaElement>('[data-testid="chat-input"]') : undefined;
      const draft = composer?.value;
      const same = sameRecipient(preview);
      const accepted = explicit ? scope() : agreed;
      const next={...preview,host:new URL(preview.destination).host,selection:choice.value,qualification:googleUse.value,byCheckbox:!explicit};
      const committed=chat.review(preview.provider,preview.model,preview.origin,key.value,preview.recipient,preview.mode);
      const credential = key.value;
      key.value = "";
      direct = sameKey = undefined;
      const saving = committed && chat.saveAgreed(committed, credential,
        () => started === revision && accepted === scope() && (explicit || consent.checked) && key.value === "");
      preview = undefined;
      redraw();
      const saved = await saving;
      form.inert = false;
      if (started !== revision) return;
      button.disabled = false;
      linked = saved && connected() ? next : undefined;
      switched = !!linked && replacing;
      if (composer) {
        // A failed save can already have retired the old route. A later save
        // may succeed without a second reset, so enforce the boundary here.
        if (linked && !same) composer.value = "";
        else if (draft && !composer.value) composer.value = draft;
      }
      if (linked) reconnectFrom = undefined;
      comparing = false;
      if (linked) displaySaved();
      else {
        review();
        showConsentError("Settings were not saved. Check the destination, key and permissions before trying again.");
      }
      redraw();
    }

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

    presentModel();
    describeConsent();
    return view => {
      if (linked && !view.keyHeld && !view.model?.ready && !session.pendingChange() && !button.disabled) {
        if (view.modelFailure?.kind === "DIRECT" || view.modelFailure?.kind === "REFUSED")
          reconnectFrom = linked;
        linked = undefined;
        comparing=false;
        clearConsent();
      }
      probe.disabled = !!testing || !view.model?.ready || !!session.pendingChange();
      testBox.hidden = comparing || (!view.model?.ready && !result.textContent);
      target.textContent = view.recipient ?? "the saved model";
      cancel.hidden = !testing;
      const saved = view.model?.ready && !session.pendingChange() ? linked : undefined;
      element("#connection-current").hidden=!saved;
      element("#active-provider").textContent=saved?"Connected to "+saved.destination+" · "+saved.model+(saved.recipient?" → "+saved.recipient:"")+".":"";
      form.hidden=!!saved && !comparing;
      change.hidden=stop.hidden=comparing;
      cancelComparison.hidden=!comparing;
      const notice = element("#change-notice");
      notice.hidden = !comparing && !reconnectFrom;
      const describe = (item: NonNullable<typeof preview>) =>
        [item.destination, item.model, item.recipient].filter(Boolean).join(" · ");
      notice.textContent = comparing && linked ?
        "Switch from " + describe(linked) + " to " + (preview ? describe(preview) : "the new settings") +
        ". The previous key, drafts, unsent edits and unused permissions will be cleared. Sent messages cannot be recalled. " +
        "Earlier conversations and receipts stay here and won’t be forwarded automatically. Reconnect each site and review permissions before continuing." :
        reconnectFrom ? "Saving ends previous site permissions and clears unsent edits to earlier messages. Reconnect each site to continue. " +
          (sameRecipient(preview) ? "We’ll keep your unsent chat draft." :
            "Changing the provider, model or recipient will clear your unsent chat draft.") +
          " Nothing is resent automatically." : "";
      summary.textContent = saved ? saved.host + " · " + saved.model + " · Settings" : session.pendingChange() ? "Review AI settings" : "No AI connected · Connect your AI";
      const testOnly = !!saved && probeOnly(saved.destination, saved.model);
      element("#data-provider").textContent = saved
        ? (testOnly ? "Connection test only · " : "Current AI · ") + describe(saved)
        : "No AI connected. Choose a provider and review the terms before chatting.";
      element("#data-scope").textContent = testOnly ? "Only a fixed test message can be sent to this destination." : dataScope;
      element("#message-target").textContent = saved ? saved.host + (saved.mode === "auto" ? " → automatic provider" : saved.mode === "fixed" ? " → " + saved.model.split(":")[0] : saved.recipient ? " → " + saved.recipient : "") : "Your AI";
      keyLine.textContent = view.keyHeld ? "Key held in this tab." : "No key held.";
      line.textContent = view.caseAllowed === false ? "Settings saved for the connection test only. Choose a different provider for a case."
        : view.model?.ready && switched ? "AI settings saved. Reconnect each site to continue an investigation. No messages or reports were sent."
        : view.model?.ready ? "Settings saved. Send a message to use this provider."
        : session.pendingChange()?.canConfirm ? "Saving the new settings…"
        : "No AI connected. Connect your AI above to start chatting.";
    };
  };
}
