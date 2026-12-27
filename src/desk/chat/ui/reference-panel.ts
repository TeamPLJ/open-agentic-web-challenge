import type { SiteWindow } from "../../drafting/preview.ts";
import type { Eligible } from "../../eligibility/check-eligibility.ts";
import type { ReadLedger } from "../../executor/read-ledger.ts";
import type { LoginMap } from "../../restore/status-channel.ts";
import type { ResetSignal } from "../../write/send-write.ts";
import { referenceChannel } from "../../write/reference-channel.ts";
import { referenceFlow, supports, type Device, type Draft } from "../../write/reference-flow.ts";
import { referenceDelivery } from "../../card/reference-delivery.ts";

function node<K extends keyof HTMLElementTagNameMap>(tag: K, text = "") {
  const item = document.createElement(tag);
  item.textContent = text;
  return item;
}

function button(label: string, act: () => void) {
  const item = node("button", label);
  item.type = "button";
  item.onclick = () => { if (item.isConnected && !item.disabled) act(); };
  return item;
}

const names = { SOCIAL: "Weave", VIDEO: "Frame" };
const reasons = { NCII: "Intimate images shared without permission", SYNTHETIC: "Altered or synthetic images",
  IMPERSONATION: "Impersonation" };

export function referencePanel(root: HTMLElement, eligible: Eligible | undefined, sessions: LoginMap,
    ledger: ReadLedger, resetSignal: () => ResetSignal, peer?: SiteWindow, device?: Device, summary?: import("./live-case.ts").LiveCase) {
  if (!eligible) return { reset() {}, close() {} };
  const usage = ledger.purposes;
  const flow = referenceFlow(eligible, { changed: () => queueMicrotask(showResults), device, sessions, peer, resetSignal, availableMs: ledger.remainingMs,
    remaining: 12, usage, open: async (login, site, purpose, signal) =>
      peer && referenceChannel(peer, login, site, purpose, signal) });
  const history = node("div");
  history.setAttribute("aria-live", "polite");
  const deliveries = new Map<string, ReturnType<typeof referenceDelivery>>();
  const resetters: ((site?: "SOCIAL" | "VIDEO") => void)[] = [];
  let closed = false;
  function showResults() {
    if (closed) return;
    history.replaceChildren();
    for (const sent of flow.attempts()) {
      const { requestId, site, account } = sent.attempt;
      if (site !== "SOCIAL" && site !== "VIDEO") continue;
      summary?.bind(site);
      summary?.book.observe(sent);
      summary?.refresh();
      if (!sent.result) continue;
      const key = JSON.stringify([site, account, sent.space, requestId]);
      let delivery = deliveries.get(key);
      if (!delivery) {
        delivery = referenceDelivery(sent, { sessions, usage, peer, changed: showResults });
        deliveries.set(key, delivery);
      }
      const line = node("article");
      history.append(line);
      const login = sessions.get(site);
      if (login?.account !== account || login?.space !== sent.space || login.expires <= Date.now()) {
        line.append(node("p", "Return to the original demo account to see this request."));
        continue;
      }
      const status = delivery.view();
      if (status.entry) summary?.book.observe(sent, { entry: status.entry }, status.failed ? "FAILED" : undefined);
      line.append(node("strong", names[site] + " · " + sent.body.kind + " · " + requestId), node("p", status.message));
      if (status.canCheck) {
        const check = button("Check original number", async () => {
          check.disabled = true;
          await delivery.check();
          showResults();
        });
        check.disabled = status.busy;
        line.append(check);
      }
    }
  }

  root.hidden = false;
  root.replaceChildren(node("h3", "Optional demo requests"),
    node("p", "You can apply without finding a post or filing a report. Each request needs its own consent and approval."),
    node("p", "Fictional sites and sample references only. No real report, fingerprint submission or face protection. Choose Manage protection separately to check a registration."));
  for (const purpose of ["HASH", "PROTECT"] as const) {
    const slot = flow[purpose];
    const title = purpose === "HASH" ? "Fingerprint submission" : "Future protection";
    const box = node("fieldset");
    box.dataset.purpose = purpose;
    box.append(node("legend", title));
    root.append(box);
    const choices = (["SOCIAL", "VIDEO"] as const).flatMap(site =>
      eligible.types.map(reason => ({ purpose, site, reason }))).filter(supports);
    if (!choices.length) {
      box.append(node("p", "Unavailable for the selected types of harm."));
      continue;
    }
    const select = node("select");
    for (const { site, reason } of choices) select.add(new Option(names[site] + " · " + reasons[reason]));
    const field = node("label", "Demo site and reason");
    field.append(select);
    const consent = node("input");
    consent.type = "checkbox";
    const allow = node("label");
    allow.append(consent, purpose === "HASH" ? " Allow this site connection and a separate copy check for fingerprint submission."
      : " Allow this site connection and a separate face check for future protection using at least two approved samples.");
    const result = node("div");
    result.setAttribute("aria-live", "polite");
    let revision = 0;
    let expiry: ReturnType<typeof setTimeout> | undefined;
    function clear(message: string) {
      revision++;
      clearTimeout(expiry);
      slot.withdraw();
      consent.checked = false;
      prepare.disabled = true;
      cancel.hidden = true;
      result.replaceChildren(node("p", message));
    }
    function review(draft: Draft, seq: number) {
      const { site, reason } = choices[select.selectedIndex];
      const approve = button("Approve " + purpose, async () => {
        if (revision !== seq) return;
        approve.disabled = true;
        clearTimeout(expiry);
        result.replaceChildren(node("p", "Checking the approved request…"));
        const sent = await slot.approve(draft);
        if (!closed && revision === seq) clear(sent.state === "STOP"
          ? "Nothing sent. Check the material, consent and login before preparing again." : "");
        showResults();
      });
      expiry = setTimeout(() => clear("The material expired. Prepare again."), Math.max(0, draft.expiresAt - Date.now()));
      result.replaceChildren(node("p", names[site] + " · " + title + " · " + reasons[reason]),
        node("p", "Only these three values go to the demo site. Images, features and answers stay on this device."),
        node("code", JSON.stringify(draft.body, null, 2)), approve);
    }
    const cancel = button("Withdraw " + purpose + " consent", () =>
      clear("Permission withdrawn. Check any attempted request below."));
    cancel.hidden = true;
    const prepare = button("Prepare " + purpose, async () => {
      const choice = choices[select.selectedIndex];
      if (!choice || !consent.checked) return;
      if (!device) return clear("On hold. A verified processing module is unavailable. Nothing sent.");
      if (!peer || !sessions.has(choice.site)) return clear("On hold. A connected demo site window and current login are required.");
      const seq = ++revision;
      prepare.disabled = true;
      cancel.hidden = false;
      result.replaceChildren(node("p", "Checking the selected material…"));
      const draft = await slot.prepare(choice, true);
      if (closed || revision !== seq) return;
      if (draft) review(draft, seq);
      else clear("On hold. Check the site, permission and verified material. No request sent.");
    });
    prepare.disabled = true;
    select.onchange = () => clear("Confirm the new choice before preparing.");
    consent.onchange = () => {
      if (consent.checked) prepare.disabled = false;
      else clear("Permission withdrawn. Check any attempted request below.");
    };
    resetters.push(site => {
      if (!site || choices[select.selectedIndex]?.site === site) clear("Previous permission ended.");
    });
    box.append(field, allow, prepare, cancel, result);
  }
  root.append(history);
  function reset(site?: "SOCIAL" | "VIDEO") {
    for (const clear of resetters) clear(site);
    for (const [key, delivery] of deliveries) if (!site || JSON.parse(key)[0] === site) delivery.stop();
    showResults();
  }
  return { reset, close() {
    closed = true;
    reset();
    flow.close();
    deliveries.clear();
    root.replaceChildren();
    root.hidden = true;
  } };
}
