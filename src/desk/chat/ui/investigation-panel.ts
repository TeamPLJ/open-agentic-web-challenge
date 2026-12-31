import { changeField } from "./change-help.ts";
import { bindNameCorrection } from "./case-facts.ts";
import { faceNotice } from "./permission-guide.ts";
import { caseReady } from "./panel.ts";
import { accountExclusions } from "./account-exclusions.ts";
import { drafter } from "../../drafting/drafter.ts";
import { chatLink, proposedReason } from "../suggestions.ts";
import { createReadLedger, localLimits } from "../../executor/read-ledger.ts";
import { createDemoConnections } from "../../executor/demo-connections.ts";
import { noticeLookup } from "../../executor/notice-lookup.ts";
import type { Suggest } from "./chat-panel.ts";
import { liveCase, type LiveCase } from "./live-case.ts";
import { caseModel } from "../case-model.ts";
import { purposeUsage } from "../../executor/purpose-usage.ts";
import { protectionPanel } from "./protection-panel.ts";
import { restoreReports } from "./status-panel.ts";
import { newCaseId } from "../../start/case-id.ts";
import { decideRoute } from "../../start/decide-route.ts";
import { parseAccountName } from "../../capture/confirm-account.ts";
import { readCapture, type OpenCapture } from "../../capture/read-capture.ts";
import { builtPaths, recognizeText } from "../../capture/recognize-text.ts";
import { ALLOWED, checkAddress } from "../../address/check-address.ts";
import { startInvestigation, type Consent } from "../../investigation/investigation.ts";
import type { Site } from "../../investigation/intake.ts";
import { lookupPanel, purpose, type Runtime } from "./lookup-panel.ts";
import { canRegister, photoDevice, photoPanel } from "./photo-panel.ts";
import type { Device, Kind } from "../../investigation/device.ts";
import { clearTab } from "./lifecycle.ts";
import { element, type Panel } from "./panel.ts";

/** A verified peer session is required for every site. No demo account is substituted here. */
export function investigationPanel(sessions: import("../../restore/status-channel.ts").LoginMap,
  runtime?: Runtime & { photoDevice?: Device; register?: (receive: Suggest) => void }): Panel {
  return (session, redraw, network) => {
    const form = element<HTMLFormElement>("#intake");
    const status = element("#investigation-status");
    const exclusions = accountExclusions();
    const clarify = element("#clarify-type");
    const options = element("#lookup-options");
    const capture = element<HTMLInputElement>("#capture");
    const review = element<HTMLFieldSetElement>("#account-review");
    const alias = element<HTMLInputElement>('[name="alias"]');
    const site = element<HTMLSelectElement>('[name="captureSite"]');
    const captureOther = element<HTMLInputElement>('[name="captureOther"]');
    const confirmed = element<HTMLInputElement>('[name="confirmed"]');
    const checkChange = changeField(element<HTMLInputElement>('[name="change"]'), element("#change-field"));
    const identity = element<HTMLInputElement>('[name="identity"]');
    const unauthorized = element<HTMLInputElement>('[name="unauthorized"]');
    const addresses = element<HTMLTextAreaElement>('[name="addresses"]');
    const creation = element<HTMLSelectElement>('[name="creationStatement"]');
    const denial = element<HTMLInputElement>('[name="denial"]');
    function updateDeclaration() {
      const adult = creation.value === "ADULT";
      element("#publication-statement").hidden = denial.disabled = !adult;
      if (!adult) denial.checked = false;
    }
    creation.addEventListener("change", updateDeclaration);
    element('[name="intimate"]').addEventListener("change", () => {
      creation.value = "";
      updateDeclaration();
    });
    const device = runtime?.photoDevice ?? photoDevice();
    element<HTMLInputElement>('[name="face"]').closest("label")!.after(faceNotice());
    const photoArea = document.createElement("div");
    photoArea.id = "photo-checks";
    element("#site-access").after(photoArea);
    let requestedKinds: Kind[] = [];
    function photoSelected() {
      return requestedKinds.some(kind => canRegister(device, kind) &&
        !!photoArea.querySelector('fieldset[data-kind="' + kind + '"]:not([data-phase="skipped"])'));
    }
    let copySites: Site[] = [];
    let photos: ReturnType<typeof photoPanel> | undefined;
    let caseId: string | undefined;
    const back = element<HTMLButtonElement>("#edit-intake");
    const routeHint = element("#route-hint");
    const edited = new Set<string>();
    const clues = element("#clues");
    const editClues = element<HTMLButtonElement>("#edit-clues");
    const suggestion = element("#suggested");
    const reasons = Array.from(form.querySelectorAll<HTMLInputElement>('[name="reason"]'));
    const intro = element("#work-intro");
    const names: Record<string, string> = { NCII: "Intimate images", SYNTHETIC: "Altered images", IMPERSONATION: "Impersonation" };
    function toggleClues(open: boolean) {
      clues.hidden = !open;
      editClues.textContent = open ? "Done editing" : "Edit clues";
      editClues.setAttribute("aria-expanded", String(open));
    }
    element('[name="face"]').addEventListener("change", describeClues);
    function describeClues() {
      const labels = reasons.filter(field => field.checked).map(field => names[field.value]);
      const count = locations().filter(x => "clue" in x).length;
      suggestion.textContent = (labels.join(" · ") || (form.querySelector('[name="face"]:checked') ? "Face search · issue unknown" : "Issue not specified")) +
        (count ? " · " + count + (count === 1 ? " post link" : " post links") : " · No post link yet");
      const guided = !!network && !suggestion.hidden && clues.hidden;
      element("#identity-fields").hidden = guided && !labels.includes(names.IMPERSONATION) &&
        !identity.value && !unauthorized.checked;
      element("#change-field").hidden = guided && !labels.includes(names.SYNTHETIC) && !element<HTMLInputElement>('[name="change"]').value;
      element("#capture-area").hidden = !!network && clues.hidden && !labels.includes(names.IMPERSONATION) && review.hidden && !reading;
    }
    editClues.onclick = () => {
      toggleClues(clues.hidden);
      describeClues();
    };
    reasons.forEach(field => field.addEventListener("change", () => {
      edited.add(field.value);
      if (field.value === "IMPERSONATION" && !field.checked) {
        identity.value = "";
        unauthorized.checked = captureOther.checked = false;
      }
      clarify.hidden = true;
      describeClues();
    }));
    identity.addEventListener("input", () => {
      unauthorized.checked = captureOther.checked = false;
    });
    let report: LiveCase | undefined;
    let desk: ReturnType<typeof startInvestigation> | undefined;
    let reading: AbortController | undefined;
    let pending: OpenCapture | undefined;
    let typedAccount = false;
    const hasAccount = () => !!pending || typedAccount;
    const restoreUsage = purposeUsage(true, () => true, 0);
    let restore: ReturnType<typeof restoreReports> | undefined;
    const manage = element<HTMLButtonElement>("#manage-protection");
    let protection: ReturnType<typeof protectionPanel> | undefined;
    const links = runtime?.links;
    const extra = links ? createDemoConnections() : undefined;
    const provider = network && runtime?.useProvider ? caseModel(network, session, redraw) : runtime?.provider;
    const ready = () => !session.pendingChange() && caseReady(session.view());
    const peerChanged = () => { void session.notePeerChange().then(redraw); redraw(); };
    let ledger: ReturnType<typeof createReadLedger> | undefined;
    const limits = () => ledger ??= createReadLedger(runtime?.config ?? localLimits(), 12);
    manage.onclick = () => {
      if (restore || protection || manage.disabled) return;
      caseId ??= newCaseId();
      report ??= liveCase(caseId, sessions);
      protection = protectionPanel(element("#protection"), caseId, sessions,
        lookup?.usage ?? limits().purposes, () => session.resetSignal(), runtime, report,
        network && provider && links && extra ? noticeLookup(network, provider, limits(), links, extra, ready, peerChanged) : undefined,
        () => session.view().recipient ?? session.view().model?.route);
      element("#protection").scrollIntoView({ block: "start" });
    };
    let lookup: ReturnType<typeof lookupPanel> | undefined;
    let receiptsOnly = false;
    let correctInvestigation: (() => void) | undefined;
    form.addEventListener("correct-eligibility", () => correctInvestigation?.());
    const access = element("#site-access");
    // A late redraw can still render an End investigation button. It must
    // never clear verified logins while the visitor is saving receipts.
    access.addEventListener("click", event => {
      if (receiptsOnly) event.stopImmediatePropagation();
    }, true);

    links?.subscribe((site, state) => {
      if (state === "ended") protection?.lost(site);
      report?.refresh();
    });

    // Invalidate all active permissions synchronously with the tab’s RESET signal.
    session.onReset(() => {
      photos?.close();
      photos = undefined;
      photoArea.replaceChildren();
      lookup?.changeSettings();
      restore?.stop();
      protection?.reset();
      links?.changeSettings();
      extra?.changeSettings();
      if (!form.hidden) {
        clearCapture();
        // Keep only the editable draft. drawOptions preserves a site only
        // when removing the capture did not change its lookup scope.
        // No grant exists until the visitor reviews and connects again.
        drawOptions(new Set());
        status.textContent = "Settings changed. Review the permissions before continuing.";
      }
    });

    function clearCapture() {
      reading?.abort();
      reading = undefined;
      pending?.cancel();
      pending = undefined;
      typedAccount = false;
      delete review.dataset.typed;
      capture.value = alias.value = site.value = "";
      confirmed.checked = false;
      captureOther.checked = false;
      captureOther.disabled = true;
      review.hidden = true;
    }

    const guidance = element("#eligibility-help");
    function eligibilityChanged() {
      const blocked = !!form.querySelector('[name="subject"] option[value="OTHER"]:checked, [name="region"] option[value="OTHER"]:checked');
      guidance.hidden = !blocked;
      if (blocked) {
        const hadTarget = confirmed.checked;
        clearCapture();
        if (hadTarget) drawOptions();
      }
      redraw();
    }
    for (const field of Array.from(form.querySelectorAll('[name="subject"], [name="region"]')))
      field.addEventListener("change", eligibilityChanged);

    function discard() {
      correctInvestigation = undefined;
      receiptsOnly = false;
      access.hidden = element("#lookup-error").hidden = false;
      guidance.hidden = true;
      ledger = undefined;
      extra?.reset();
      exclusions.reset();
      clarify.hidden = true;
      edited.clear();
      editClues.hidden = true;
      toggleClues(true);
      element("#change-field").hidden = element("#identity-fields").hidden = element("#capture-area").hidden = false;
      element<HTMLDetailsElement>("#statement").open = false;
      intro.hidden = true;
      back.hidden = true;
      back.onclick = null;
      requestedKinds = [];
      copySites = [];
      photoArea.replaceChildren();
      photos?.close();
      photos = undefined;
      creation.value = "";
      updateDeclaration();
      clearCapture();
      protection?.close();
      protection = undefined;
      manage.disabled = false;
      element("#model-settings").inert = element("#chat-form").inert = false;
      restore?.close();
      restore = undefined;
      lookup?.end();
      lookup = undefined;
      links?.reset();
      desk = undefined;
      report?.close();
      report = undefined;
      caseId = undefined;
      form.hidden = true;
      element("#suggested").hidden = true;
      status.textContent = "";
      options.replaceChildren();
      element("#checks").replaceChildren();
    }

    form.addEventListener("reset", discard);

    // The standalone preview has a conversation, but no investigation form.
    // Its restart must still clear the existing tab after confirmation.
    function previewInUse() {
      if (network) return false;
      const view = session.view();
      return !!(view.keyHeld || caseReady(view) || view.replies.length);
    }
    function open(resume: boolean) {
      if (!form.hidden || caseId || restore || resume || previewInUse()) clearTab(session, redraw);
      else form.reset();
      const route = decideRoute({ start: false, resume }, newCaseId);
      manage.disabled = route.route === "RESTORE";
      element("#model-settings").inert = element("#chat-form").inert = manage.disabled;
      if (route.route === "RESTORE") restore = restoreReports(element("#drafts"), sessions, restoreUsage, runtime?.drafts?.siteWindow, links);
      if (route.route === "RESTORE") {
        status.textContent = "Existing files are for status checks only. No new investigation started.";
        return;
      }

      if (!network) return;
      form.hidden = false;
      drawOptions();
    }

    // Opening the composer starts a conversation. Only a request needs a case.
    function beginRequest() {
      if (caseId) return;
      const route = decideRoute({ start: true }, newCaseId);
      if (route.route === "INTAKE") caseId = route.caseId;
    }

    // Model text never supplies addresses, facts or permissions. Merge only
    // validated links from this message and preserve manual corrections.
    runtime?.register?.((message, types, search, questions) => {
      if (restore || receiptsOnly || !guidance.hidden) return;
      const urls = new Map<string, string>();
      for (const token of message.split(/\s+/)) {
        const item = chatLink(token);
        if (!("clue" in item)) continue;
        const origin = ALLOWED.find(row => row.site === item.site)?.origin;
        if (origin) urls.set([item.site, item.service, item.postId].join("/"), origin + "/" + item.service + "/" + item.postId);
      }
      if (!urls.size && !types.length && !search && !questions?.length) return;
      if (lookup || desk) {
        if (urls.size) status.textContent = "This investigation has a fixed scope. No link was added. Go back before connecting or start a new case for new targets.";
        return;
      }
      if (form.hidden) open(false);
      // A question may open the conversation without starting an investigation.
      if (urls.size || types.length || search) beginRequest();
      if (form.hidden) return;
      for (const item of locations()) {
        if ("clue" in item) urls.delete([item.site, item.service, item.postId].join("/"));
      }
      const proposed = reasons.filter(f => !edited.has(f.value) && types.some(t => t === f.value));
      const previous = reasons.filter(f => f.checked && !edited.has(f.value) && !proposed.includes(f));
      // Never silently change private answers or merge an ambiguous correction.
      const added = proposed.filter(f => !f.checked);
      if (previous.length && added.length) {
        clarify.hidden = false;
        element("#type-question").textContent = "Did you mean to add " + added.map(f => names[f.value]).join(" and ") +
          " or replace " + previous.map(f => names[f.value]).join(" and ") + "?";
        for (const op of ["add", "replace", "dismiss"]) {
          element("#type-" + op).onclick = () => {
            if (clarify.hidden || form.hidden) return;
            for (const field of [...previous, ...added]) {
              if (!edited.has(field.value)) {
                const selected = previous.includes(field) ? op !== "replace" : op !== "dismiss";
                if (field.checked !== selected) {
                  field.checked = selected;
                  field.dispatchEvent(new Event("change"));
                }
              }
              edited.add(field.value);
            }
            clarify.hidden = true;
            describeClues();
            describe();
          };
        }
      } else if (proposed.length) {
        clarify.hidden = true;
        for (const field of proposed) field.checked = true;
      }
      if (urls.size) {
        addresses.value = [addresses.value.trim(), ...urls.values()].filter(Boolean).join("\n");
        drawOptions(new Set([...urls.values()].map(chatLink).flatMap(x => "site" in x ? [x.site] : [])));
      }
      if (suggestion.hidden) toggleClues(!search && !reasons.some(el => el.checked));
      suggestion.hidden = editClues.hidden = false;
      describeClues();
      describe();
    });

    element("#start-intake").addEventListener("click", event => {
      const savedWork = lookup || sessions.has("SOCIAL") || sessions.has("VIDEO") ||
        (restore && element("#drafts").querySelector("article")) || session.view().keyHeld || caseReady(session.view()) ||
        element<HTMLInputElement>("#model-key").value || element<HTMLTextAreaElement>("#chat-message").value ||
        (!form.hidden && (form.querySelector("input:checked, select:valid[required], #excluded-list li") ||
          addresses.value || hasAccount()));
      if ((previewInUse() || (network && savedWork)) &&
        !window.confirm("Start a new case? Save your report file first. Your key, messages, photos and unfinished work will be cleared.")) {
        event.stopImmediatePropagation();
        return;
      }
      open(false);
      if (ready()) element("#chat-message").focus();
      else {
        element<HTMLDetailsElement>("#setup").open = true;
        element("#provider-choice").focus();
      }
    });
    element("#restore-intake").addEventListener("click", () => {
      open(true);
      element("#drafts").scrollIntoView({ block: "start" });
    });

    function locations() {
      return addresses.value.split(/\r?\n/).filter(Boolean).map(line => chatLink(line.trim()));
    }

    function describe() {
      const hasClue = locations().some(item => "clue" in item) || (hasAccount() && confirmed.checked);
      const impersonation = form.querySelector<HTMLInputElement>('[value="IMPERSONATION"]')?.checked;
      routeHint.textContent = hasClue ? "Start with the posts or account you identified. You can widen the search."
        : "No link? Search public posts using a shared image or two photos of yourself. This can take a few minutes.";
      if (impersonation && !hasClue) routeHint.textContent += " A screenshot can help identify an impersonating account.";
    }
    form.addEventListener("change", describe);
    form.querySelector('[name="copy"]')!.addEventListener("change", event => {
      if ((event.target as HTMLInputElement).checked && !suggestion.hidden) {
        element<HTMLDetailsElement>("#statement").open = true;
      }
    });
    let lastAddresses = new Map<string, string>();
    function addressMap() {
      const normalized = locations().flatMap(item => "clue" in item ? [item] : []);
      return new Map(["SOCIAL", "VIDEO"].map(key =>
        [key, normalized.filter(it => it.site === key).map(it => it.service + "/" + it.postId).sort().join(",")]));
    }
    function drawOptions(changed?: Set<Site>) {
      lastAddresses = addressMap();
      // The statement about who operates the linked accounts must not
      // silently expand to posts added later in chat or Case details.
      if (changed?.size) {
        unauthorized.checked = false;
        unauthorized.dispatchEvent(new Event("scope-changed"));
      }
      const previous = new Map(Array.from(options.querySelectorAll<HTMLInputElement>("input:checked"), i => [i.name, i.value]));
      describe();
      options.replaceChildren();
      const sites = new Set(locations().flatMap(item => "site" in item ? [item.site as string] : []));
      if (hasAccount() && confirmed.checked && site.value && parseAccountName(alias.value)) sites.add(site.value);
      for (const key of ["SOCIAL", "VIDEO"] as const) {
        const label = document.createElement("label");
        const item = document.createElement("input");
        item.type = "checkbox";
        item.name = key;
        const exact = sites.has(key);
        item.value = exact ? "TARGETS" : "LIST";
        const preserve = changed && !changed.has(key);
        item.checked = !!preserve && previous.get(key) === item.value;
        label.append(item, " " + purpose(key, exact ? "TARGETS" : "LIST"));
        options.append(label);
        if (exact) {
          const extra = document.createElement("label");
          const expand = document.createElement("input");
          expand.type = "checkbox";
          expand.name = "explore-" + key;
          expand.disabled = !item.checked;
          expand.checked = item.checked && previous.has(expand.name);
          item.addEventListener("change", () => {
            if (!item.checked) expand.checked = false;
            expand.disabled = !item.checked;
          });
          extra.append(expand, " " + purpose(key, "LIST"));
          options.append(extra);
        }
      }
      // Changing a clue can remove one target without affecting the other site's selection.
      if (previous.size && !options.querySelector("input:checked")) form.dispatchEvent(new Event("sites-cleared"));
    }

    addresses.addEventListener("input", () => {
      const changed = new Set<Site>();
      const next = addressMap();
      for (const key of ["SOCIAL", "VIDEO"] as const) {
        if (next.get(key) !== lastAddresses.get(key)) changed.add(key);
      }
      drawOptions(changed);
      describeClues();
    });
    confirmed.addEventListener("change", () => {
      captureOther.checked = false;
      captureOther.disabled = !confirmed.checked;
      form.dispatchEvent(new Event("capture-scope"));
      drawOptions();
    });
    for (const input of [alias, site]) input.addEventListener("input", () => {
      confirmed.checked = captureOther.checked = false;
      captureOther.disabled = true;
      drawOptions(new Set());
    });
    element("#enter-account").addEventListener("click", () => {
      clearCapture();
      typedAccount = true;
      review.dataset.typed = "true";
      review.hidden = false;
      drawOptions(new Set());
      describeClues();
      status.textContent = "Choose a site and confirm the exact account to look up.";
      alias.focus();
    });
    element("#remove-account-clue").addEventListener("click", () => {
      const changed = confirmed.checked ? new Set<Site>([site.value as Site]) : new Set<Site>();
      clearCapture();
      drawOptions(changed);
      if (changed.size) form.dispatchEvent(new Event("capture-scope"));
      status.textContent = "";
    });
    capture.addEventListener("change", async () => {
      const image = capture.files?.[0];
      clearCapture();
      drawOptions(new Set());
      if (!image) return;
      const controller = new AbortController();
      reading = controller;
      status.textContent = "Reading on this device…";
      const result = await readCapture(image, file =>
        recognizeText(file, builtPaths(new URL("./ocr/", document.baseURI)), controller.signal));
      if (controller.signal.aborted) {
        if ("cancel" in result) result.cancel();
        return;
      }
      reading = undefined;
      if (!("candidate" in result)) {
        status.textContent = "Could not read a name. Try another screenshot or continue without it.";
        return;
      }
      pending = result;
      alias.value = result.candidate ?? "";
      review.hidden = false;
      status.textContent = "Check the name and site before using this clue.";
    });

    // A native Enter in a clue or exclusion field is never a request to investigate.
    // Use the same validation and intake processing, only for the current chat action.
    let reviewing = false;
    form.addEventListener("review-investigation", () => {
      if (reviewing || !ready() || suggestion.hidden || form.hidden || !guidance.hidden || receiptsOnly) return;
      reviewing = true;
      try { form.requestSubmit(); }
      finally { reviewing = false; }
    });
    form.addEventListener("submit", event => {
      event.preventDefault();
      if (!reviewing || !ready() || form.hidden || !guidance.hidden || receiptsOnly) return;
      if (!clarify.hidden) {
        element("#type-add").focus();
        return;
      }
      const data = new FormData(form);
      const types = data.getAll("reason");
      const discovery = !types.length && data.has("face") && !data.has("copy") && !addresses.value.trim() &&
        ["VIDEO", "SOCIAL"].some(site => data.get(site) === "LIST");
      if (!types.length && !discovery) {
        toggleClues(true);
        reasons[0].focus();
        status.textContent = "Choose at least one type of harm.";
        return;
      }
      addresses.value = addresses.value.split(/\r?\n/).map(line => {
        const item = chatLink(line.trim());
        if (!("clue" in item) || "clue" in checkAddress(line.trim())) return line.trim();
        return ALLOWED.find(row => row.site === item.site)!.origin + "/" + item.service + "/" + item.postId;
      }).join("\n");
      const captures = [];
      const directAccounts = [];
      const accounts = exclusions.read();
      if (!accounts) return;
      const impersonator: typeof accounts = [];
      if (hasAccount() && confirmed.checked) {
        const ocr = pending?.candidate;
        const result = site.value && pending?.confirm(alias.value);
        const name = typedAccount ? parseAccountName(alias.value) : result && result.released ? result.alias : undefined;
        if (!name || (site.value !== "SOCIAL" && site.value !== "VIDEO")) {
          status.textContent = "Check the site and account name.";
          return;
        }
        if (typedAccount) directAccounts.push({ site: site.value, alias: name, confirmed: true });
        else captures.push({ site: site.value, ocr, edited: alias.value, confirmed: true });
        if (types.includes("IMPERSONATION") && data.has("captureOther")) {
          if (accounts.some(a => a.site === site.value && a.alias === name)) {
            status.textContent = "This account is also excluded. Check the account name and your exclusions.";
            clearCapture();
            drawOptions();
            return;
          }
          impersonator.push({ site: site.value as Site, alias: name, own: false, allowed: false, takenOver: false });
        }
      }
      const intimate = data.get("intimate") || "unknown";
      beginRequest();
      if (!caseId) return;
      const owner = { caseId, person: crypto.randomUUID() };
      const targets = locations().flatMap(item => "site" in item ? [item.service + "/" + item.postId] : []);
      const ageAtCreation = targets.length || data.has("copy") ? creation.value || undefined : undefined;
      const otherOperator = types.includes("IMPERSONATION") && data.has("unauthorized");
      const statement = { id: crypto.randomUUID(), revision: 1, targets,
        ageAtCreation, denied: ageAtCreation === "ADULT" && data.has("denial") ? true : undefined,
        private: intimate === "unknown" ? undefined : intimate === "yes",
        change: types.includes("SYNTHETIC") ? checkChange() : undefined,
        confirmedChange: types.includes("SYNTHETIC") ? checkChange() : undefined,
        identity: types.includes("IMPERSONATION") ? String(data.get("identity") ?? "").trim() || undefined : undefined,
        unauthorized: otherOperator || impersonator.length > 0, otherOperator };
      desk = startInvestigation({ ...owner, statement: { ...statement, accounts: [...accounts, ...impersonator] }, subject: data.get("subject"), region: data.get("region"),
        ...(discovery ? { purpose: "FACE_DISCOVERY", type: null, types, intimate: null }
          : { type: types[0], types, intimate: intimate === "unknown" ? null : intimate === "yes" }),
        addresses: addresses.value.split(/\r?\n/), captures, directAccounts }, key => {
          const session = sessions.get(key);
          return session && { ...session, ...owner };
        }, network, device);
      if ("state" in desk) {
        status.textContent = desk.state === "GUIDANCE" ? "This route is for adults in the US acting for themselves. No lookup started."
          : "Check your answers. No lookup started.";
        clearCapture();
        drawOptions();
        return;
      }
      const labels = new Map([["NCII", "Intimate images"], ["SYNTHETIC", "Altered images"], ["IMPERSONATION", "Impersonation"]]);
      const notes = [discovery ? "Face search · issue unknown" : types.map(type => labels.get(String(type))).join(" · ")];
      if (!data.has("SOCIAL") && !data.has("VIDEO")) notes.push("No public search selected. You can still make a separate request.");
      const bad = locations().filter(item => "state" in item).length;
      if (bad) notes.push("Invalid addresses skipped: " + bad + ".");
      const permissions = new Map<Site, Consent>();
      for (const key of ["SOCIAL", "VIDEO"] as const) {
        const scope = data.get(key);
        if (scope !== "TARGETS" && scope !== "LIST") continue;
        const explore = scope === "LIST" || data.has("explore-" + key);
        permissions.set(key, { lookup: true, scope: explore ? "LIST" : "TARGETS", explore });
      }
      protection?.close();
      protection = undefined;
      links?.reset();
      report ??= liveCase(caseId, sessions);
      const run = runtime && { ...runtime, drafts:runtime.drafts && {...runtime.drafts, reviewRequest:session.reviewRequest,
          draft:network && runtime.useProvider ? drafter(network,session,ready) : runtime.drafts.draft,
          suggest:runtime.drafts.suggest ?? ((where,reasons) =>
            proposedReason(session.view().priority,where.service,reasons))}, ledger: limits(), provider, ready: runtime.ready ?? ready,
          failure: () => session.view().modelFailure };
      const kinds: Kind[] = [];
      for (const [field, kind, label] of [["copy", "COPY", "Copy"], ["face", "FACE_PAST", "Face"]] as const) {
        if (!data.has(field)) continue;
        kinds.push(kind);
        if (!canRegister(device, kind)) notes.push(label + " check not performed: module unavailable.");
      }
      lookup = lookupPanel(desk, permissions, peerChanged,
        () => session.resetSignal(), sessions, run, report, kinds.some(kind => canRegister(device, kind)),
        () => !receiptsOnly && !session.pendingChange());
      const current = desk;
      let exceptions = accounts;
      if (types.includes("IMPERSONATION")) bindNameCorrection(form, current.closed, () => {
        const version = statement.revision;
        const valid = () => current === desk && !current.closed.aborted && !receiptsOnly && version === statement.revision;
        if (!valid()) return;
        return {current:valid, read:() => valid() ? statement.identity ?? "" : "", revise(name) {
          if (!valid() || !name.trim() || name.length > 100 || name.includes("\n") || name.includes("\r")) return false;
          if (statement.identity === name) return true;
          const changed = { ...statement, revision: version + 1, identity:name, otherOperator:false, unauthorized:false };
          if (!current.reviseStatement({ ...changed, accounts:exceptions })) return false;
          Object.assign(statement, changed);
          // Mirror a correction only while Back to answers can restore this form.
          // After release the live statement is the sole source for the editor.
          if (!back.hidden) {
            identity.value = name;
            identity.dispatchEvent(new Event("input"));
          }
          impersonator.length = 0;
          unauthorized.checked = captureOther.checked = false;
          lookup?.refreshStatement();
          return true;
        }};
      });
      exclusions.activate(current.closed, next => {
        if (impersonator.some(other => next.some(row => row.site === other.site && row.alias === other.alias))) return false;
        const revision = statement.revision + 1;
        if (!current.reviseStatement({ ...statement, revision, accounts: [...next, ...impersonator] })) return false;
        statement.revision = revision;
        exceptions = next;
        // A registered copy declaration belongs only to the original statement.
        const copies = photoArea.querySelector<HTMLInputElement>('[name="copyStatement"]:checked:disabled');
        if (copies) {
          copies.checked = false;
          status.textContent = "Your statement no longer applies to exact copies. Register the image again to apply it.";
        }
        lookup?.refreshStatement();
        return true;
      });
      requestedKinds = kinds;
      copySites = [...permissions.keys()];
      if (kinds.length) {
        const active = lookup;
        photos = photoPanel(photoArea, desk, device, kinds, active.advance, () => {
          active.refreshPhotos(photoSelected());
          status.textContent = notes.filter(line => !line.includes("module unavailable")).join("\n");
        }, copySites, active);
      }
      // Before site access, the visitor can correct the same form. A
      // submitted/connected case must never be silently discarded here.
      const active = lookup;
      const release = () => {
        back.hidden = true;
        back.onclick = null;
        clearCapture();
        addresses.value = "";
        element<HTMLInputElement>('[name="change"]').value = identity.value = "";
        checkChange();
        identity.dispatchEvent(new Event("input"));
        creation.value = "";
        updateDeclaration();
      };
      back.hidden = !!captures.length || !!(sessions.has("SOCIAL") || sessions.has("VIDEO")) || !links;
      if (back.hidden) release();
      function returnToAnswers(correcting: boolean) {
        correctInvestigation = undefined;
        const released = back.hidden;
        back.hidden = true;
        back.onclick = null;
        photos?.close();
        photos = undefined;
        requestedKinds = [];
        copySites = [];
        photoArea.replaceChildren();
        exclusions.returnToIntake();
        intro.hidden = true;
        if (correcting) {
          // A successful reserve is recorded synchronously, even while the
          // outcome is unknown. Recreating that flow would lose its occupied
          // targets and allow the same request to be submitted again.
          receiptsOnly = active.usage.report().entries.some(entry => entry.stage === "submission");
          protection?.close();
          protection = undefined;
          extra?.changeSettings();
          permissions.clear();
          active.changeSettings();
          links?.changeSettings();
          if (receiptsOnly) {
            current.close();
            // Keep verified receipt/status controls, never the old eligibility
            // snapshot used to offer a new fingerprint or protection request.
            for (const field of Array.from(element("#references").querySelectorAll("fieldset[data-purpose]"))) field.remove();
            access.hidden = element("#lookup-error").hidden = true;
            element("#lookup-error").textContent = "";
            status.textContent = "Investigation stopped. A request was already sent or may be in transit. Answers cannot be changed for that request. Keep the original numbers and check their status. Do not resend.";
            redraw();
            status.scrollIntoView({ block: "start" });
            return;
          }
          report?.close();
          report = undefined;
          if (released) {
            clearCapture();
            drawOptions();
            for (const field of Array.from(form.querySelectorAll<HTMLInputElement>('[name="copy"], [name="face"]'))) field.checked = false;
            describeClues();
          }
        }
        active.end();
        lookup = undefined;
        desk = undefined;
        element("#checks").replaceChildren();
        status.textContent = correcting ? "Investigation stopped. Review your answer and allow each check again. Previous calls still count." +
          (released ? " Re-enter any links and statements you still want to use." : "") : "";
        form.hidden = false;
        form.scrollIntoView({ block: "start" });
        redraw();
      }
      correctInvestigation = () => {
        if (active !== lookup || !form.hidden) return;
        returnToAnswers(true);
        // Notify the conversation's normal Back to answers listeners too.
        if (!form.hidden) form.dispatchEvent(new Event("eligibility-reopened"));
      };
      if (!back.hidden) back.onclick = () => {
        if (active !== lookup || back.hidden || sessions.has("SOCIAL") || sessions.has("VIDEO")) return;
        returnToAnswers(false);
      };
      form.hidden = true;
      if (!back.hidden) {
        const invalidate = (event: Event) => {
          if (active !== lookup || back.hidden) return;
          if ((event.target as Element)?.closest("#site-access button, #references button, #photo-checks button:not([data-skip]), #checks button, #manage-protection")) release();
        };
        document.addEventListener("click", invalidate, { capture: true, signal: desk.closed });
      }
      intro.hidden = !permissions.size;
      status.textContent = notes.join("\n");
      void lookup.advance();
      redraw();
      status.scrollIntoView({ block: "start" });
    });

    return () => {
      lookup?.refreshConsent();
      if (!photos && requestedKinds.length && desk && "request" in desk && lookup &&
          !desk.closed.aborted && !session.pendingChange() && !photoArea.childElementCount) {
        for (const kind of requestedKinds) {
          if (!canRegister(device, kind)) continue;
          const allow = document.createElement("button");
          allow.type = "button";
          allow.textContent = kind === "COPY" ? "Allow copy comparison again" : "Allow face comparison again";
          allow.onclick = () => {
            if (!allow.isConnected || !desk || !("request" in desk) || desk.closed.aborted ||
                session.pendingChange() || !lookup) return;
            allow.remove();
            const area = document.createElement("div");
            photoArea.append(area);
            const active = lookup;
            const panel = photoPanel(area, desk, device, [kind], active.advance,
              () => active.refreshPhotos(photoSelected()), copySites, active);
            active.refreshPhotos(photoSelected());
            const previous = photos;
            photos = { close() { previous?.close(); panel.close(); photoArea.replaceChildren(); } };
          };
          photoArea.append(allow);
        }
      }
      report?.refresh();
    };
  };
}
