import { liveCase, type LiveCase } from "./live-case.ts";
import { caseModel } from "../case-model.ts";
import { purposeUsage } from "../../executor/purpose-usage.ts";
import { protectionPanel } from "./protection-panel.ts";
import { restoreReports } from "./status-panel.ts";
import { newCaseId } from "../../start/case-id.ts";
import { decideRoute } from "../../start/decide-route.ts";
import { readCapture, type OpenCapture } from "../../capture/read-capture.ts";
import { builtPaths, recognizeText } from "../../capture/recognize-text.ts";
import { checkAddress } from "../../address/check-address.ts";
import { startInvestigation, type Consent } from "../../investigation/investigation.ts";
import type { Site } from "../../investigation/intake.ts";
import { lookupPanel, purpose, type Runtime } from "./lookup-panel.ts";
import { canRegister, photoDevice, photoPanel } from "./photo-panel.ts";
import type { Device, Kind } from "../../investigation/device.ts";
import { clearTab } from "./lifecycle.ts";
import { element, type Panel } from "./panel.ts";

/** A verified peer session is required for every site. No demo account is substituted here. */
export function investigationPanel(sessions: import("../../restore/status-channel.ts").LoginMap,
  runtime?: Runtime & { photoDevice?: Device }): Panel {
  return (session, redraw, network) => {
    const form = element<HTMLFormElement>("#intake");
    const status = element("#investigation-status");
    const options = element("#lookup-options");
    const capture = element<HTMLInputElement>("#capture");
    const review = element<HTMLFieldSetElement>("#account-review");
    const alias = element<HTMLInputElement>('[name="alias"]');
    const site = element<HTMLSelectElement>('[name="captureSite"]');
    const captureOther = element<HTMLInputElement>('[name="captureOther"]');
    const confirmed = element<HTMLInputElement>('[name="confirmed"]');
    const addresses = element<HTMLTextAreaElement>('[name="addresses"]');
    const creation = element<HTMLSelectElement>('[name="creationStatement"]');
    const denial = element<HTMLInputElement>('[name="denial"]');
    function updateDeclaration() {
      const adult = creation.value === "ADULT";
      element("#publication-statement").hidden = denial.disabled = !adult;
      if (!adult) denial.checked = false;
    }
    creation.addEventListener("change", updateDeclaration);
    const device = runtime?.photoDevice ?? photoDevice();
    const photoArea = document.createElement("div");
    photoArea.id = "photo-checks";
    element("#site-access").after(photoArea);
    let requestedKinds: Kind[] = [];
    let copySites: Site[] = [];
    let photos: ReturnType<typeof photoPanel> | undefined;
    let caseId: string | undefined;
    let report: LiveCase | undefined;
    let desk: ReturnType<typeof startInvestigation> | undefined;
    let reading: AbortController | undefined;
    let pending: OpenCapture | undefined;
    const restoreUsage = purposeUsage(true, () => true, 0);
    let restore: ReturnType<typeof restoreReports> | undefined;
    const manage = element<HTMLButtonElement>("#manage-protection");
    let protection: ReturnType<typeof protectionPanel> | undefined;
    manage.onclick = () => {
      if (restore || protection || manage.disabled) return;
      caseId ??= newCaseId();
      report ??= liveCase(caseId, sessions);
      protection = protectionPanel(element("#protection"), caseId, sessions,
        lookup?.usage ?? purposeUsage(false, () => true, 12), () => session.resetSignal(), runtime, report);
    };
    let lookup: ReturnType<typeof lookupPanel> | undefined;

    const links = runtime?.links;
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
      if (!form.hidden) {
        clearCapture();
        drawOptions();
        for (const field of Array.from(form.querySelectorAll<HTMLInputElement>('[name="copy"], [name="face"]'))) field.checked = false;
        status.textContent = "Settings changed. Review the permissions before continuing.";
      }
    });

    function clearCapture() {
      reading?.abort();
      reading = undefined;
      pending?.cancel();
      pending = undefined;
      capture.value = alias.value = site.value = "";
      confirmed.checked = false;
      captureOther.checked = false;
      captureOther.disabled = true;
      review.hidden = true;
    }

    function discard() {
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
      status.textContent = "";
      options.replaceChildren();
      element("#checks").replaceChildren();
    }

    form.addEventListener("reset", discard);

    function open(resume: boolean) {
      if (caseId || restore || resume) clearTab(session, redraw);
      else form.reset();
      const route = decideRoute({ start: true, resume }, newCaseId);
      manage.disabled = route.route === "RESTORE";
      element("#model-settings").inert = element("#chat-form").inert = manage.disabled;
      if (route.route === "RESTORE") restore = restoreReports(element("#drafts"), sessions, restoreUsage, runtime?.drafts?.siteWindow, links);
      if (route.route !== "INTAKE") {
        status.textContent = "Existing files are for status checks only. No new investigation started.";
        return;
      }
      caseId = route.caseId;
      form.hidden = false;
      drawOptions();
    }

    element("#start-intake").addEventListener("click", () => open(false));
    element("#restore-intake").addEventListener("click", () => open(true));

    function locations() {
      return addresses.value.split(/\r?\n/).filter(Boolean).map(checkAddress);
    }

    function drawOptions() {
      options.replaceChildren();
      const sites = new Set(locations().flatMap(item => "site" in item ? [item.site as string] : []));
      if (pending && confirmed.checked && site.value) sites.add(site.value);
      for (const key of ["SOCIAL", "VIDEO"] as const) {
        const label = document.createElement("label");
        const item = document.createElement("input");
        item.type = "checkbox";
        item.name = key;
        const exact = sites.has(key);
        item.value = exact ? "TARGETS" : "LIST";
        label.append(item, " " + purpose(key, exact ? "TARGETS" : "LIST"));
        options.append(label);
        if (exact) {
          const extra = document.createElement("label");
          const expand = document.createElement("input");
          expand.type = "checkbox";
          expand.name = "explore-" + key;
          expand.disabled = true;
          item.addEventListener("change", () => {
            if (!item.checked) expand.checked = false;
            expand.disabled = !item.checked;
          });
          extra.append(expand, " " + purpose(key, "LIST"));
          options.append(extra);
        }
      }
    }

    addresses.addEventListener("input", drawOptions);
    confirmed.addEventListener("change", () => {
      captureOther.checked = false;
      captureOther.disabled = !confirmed.checked;
      drawOptions();
    });
    for (const input of [alias, site]) input.addEventListener("input", () => {
      confirmed.checked = captureOther.checked = false;
      captureOther.disabled = true;
      drawOptions();
    });
    capture.addEventListener("change", async () => {
      const image = capture.files?.[0];
      clearCapture();
      drawOptions();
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

    form.addEventListener("submit", event => {
      event.preventDefault();
      if (!caseId || form.hidden) return;
      const data = new FormData(form);
      const types = data.getAll("reason");
      if (!types.length) {
        status.textContent = "Choose at least one type of harm.";
        return;
      }
      const captures = [];
      const accounts = [];
      if (pending && confirmed.checked) {
        const ocr = pending.candidate;
        const account = site.value ? pending.confirm(alias.value) : undefined;
        if (!account?.released) {
          status.textContent = "Check the site and account name.";
          return;
        }
        captures.push({ site: site.value, ocr, edited: alias.value, confirmed: true });
        if (types.includes("IMPERSONATION") && data.has("captureOther")) {
          accounts.push({ site: site.value, alias: account.alias, own: false, allowed: false, takenOver: false });
        }
      }
      const intimate = data.get("intimate");
      const owner = { caseId, person: crypto.randomUUID() };
      const targets = locations().flatMap(item => "site" in item ? [item.service + "/" + item.postId] : []);
      const ageAtCreation = targets.length || data.has("copy") ? creation.value || undefined : undefined;
      const statement = { id: crypto.randomUUID(), revision: 1, targets,
        ageAtCreation, denied: ageAtCreation === "ADULT" && data.has("denial") ? true : undefined,
        private: intimate === "unknown" ? undefined : intimate === "yes",
        change: String(data.get("change") ?? "").trim() || undefined,
        identity: String(data.get("identity") ?? "").trim() || undefined,
        accounts, unauthorized: data.has("unauthorized") || accounts.length > 0, otherOperator: data.has("unauthorized") };
      creation.value = "";
      updateDeclaration();
      for (const name of ["change", "identity"]) element<HTMLInputElement>('[name="' + name + '"]').value = "";
      desk = startInvestigation({ ...owner, statement, subject: data.get("subject"), region: data.get("region"),
        type: types[0], types, intimate: intimate === "unknown" ? null : intimate === "yes",
        addresses: addresses.value.split(/\r?\n/), captures }, key => {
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
      const notes = ["Recorded in this tab: " + types.join(", ") + "."];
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
      const run = network && runtime?.useProvider ? { ...runtime,
        provider: caseModel(network, session, redraw), ready: () => session.view().model?.ready === true } : runtime;
      const kinds: Kind[] = [];
      for (const [field, kind, label] of [["copy", "COPY", "Copy"], ["face", "FACE_PAST", "Face"]] as const) {
        if (!data.has(field)) continue;
        kinds.push(kind);
        if (!canRegister(device, kind)) notes.push(label + " check not performed: module unavailable.");
      }
      lookup = lookupPanel(desk, permissions, () => { void session.notePeerChange().then(redraw); redraw(); },
        () => session.resetSignal(), sessions, run, report, kinds.some(kind => canRegister(device, kind)),
        () => !session.pendingChange());
      requestedKinds = kinds;
      copySites = [...permissions.keys()];
      if (kinds.length) {
        const active = lookup;
        photos = photoPanel(photoArea, desk, device, kinds, active.advance, () => {
          active.refreshPhotos(kinds.some(kind => canRegister(device, kind)));
          status.textContent = notes.filter(line => !line.includes("module unavailable")).join("\n");
        }, copySites);
      }
      clearCapture();
      addresses.value = "";
      form.hidden = true;
      status.textContent = notes.join("\n");
      void lookup.advance();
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
              () => active.refreshPhotos(requestedKinds.some(item => canRegister(device, item))), copySites);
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
