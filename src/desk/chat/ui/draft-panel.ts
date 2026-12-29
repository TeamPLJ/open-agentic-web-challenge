import { describesChange } from "../../../change-description.ts";
import { paintDrafts, paintAttempts, type BoardAttempt } from "./case-board.ts";
import type { caseProgress } from "./case-progress.ts";
import { verifiedLogin, type LiveCase } from "./live-case.ts";
import { draftBook, type Ports } from "../../drafting/book.ts";
import type { Field } from "../../drafting/facts.ts";
import { readPreview, type SiteWindow } from "../../drafting/preview.ts";
import type { Desk } from "../../executor/bound-read.ts";
import { siteOrigin, type createPublicLookup } from "../../executor/public-lookup.ts";
import type { Site } from "../../investigation/intake.ts";
import { reportChannel } from "../../drafting/report-channel.ts";
import { reportFlow } from "../../write/report-flow.ts";
import type { ReadLedger } from "../../executor/read-ledger.ts";
import type { ResetSignal } from "../../write/send-write.ts";
import { reportRows } from "./status-panel.ts";
import type { LoginMap } from "../../restore/status-channel.ts";
import { originalReport } from "../../card/report-delivery.ts";
import { report } from "../../../platform/draft/index.ts";
import { element } from "./panel.ts";

export type DraftRuntime = {
  siteWindow: SiteWindow;
  issue?: Ports["issue"];
  reportLimit?: number;
  suggest?: Ports["suggest"];
};
const names = { SOCIAL: "Weave", VIDEO: "Frame" };
const prompts: Record<Field, string> = {
  private: "Is this private intimate material?",
  ageAtCreation: "Were you an adult when this material was created?",
  consent: "Did you allow this material to be shared publicly in these posts?",
  description: "Briefly describe the harm.",
  medium: "Which part of the video was affected?",
  change: "What was changed?",
  timeRange: "When does the scene start in this video? (mm:ss)",
};
const labels: Record<Field, string> = {
  private: "private material", ageAtCreation: "age at creation", consent: "sharing permission",
  description: "description", change: "alteration", medium: "medium", timeRange: "start time",
};
const explain: Record<string, string> = {
  AGE_RESTRICTION: "You were under 18 when this material was created. This form is unavailable.",
  PUBLICATION_ALLOWED: "You allowed this publication. This reporting route is unavailable.",
  NO_SUPPORTED_FORM: "This service has no supported form for this reason.",
  CHECK_EXCEPTIONS: "Your earlier exceptions were cleared. Confirm the current list before preparing reports.",
  EXCEPTION: "Excluded under your account or publication permissions.",
  INSUFFICIENT_EVIDENCE: "There is insufficient evidence for this post.",
  DRAFT_NOT_READY: "Preparation on hold. A current post and preview are required.",
  MISSING_FIELDS: "Waiting for the details below.",
  INVALID_FIELDS: "Check the highlighted field below.",
  RECHECK_POST: "This post changed or could not be verified. Check the current version before preparing a report.",
  CONFLICT: "Answers conflict. Review the details for this material.",
  NUMBER_EXPIRED: "The number expired. Recheck this site for a new draft and approval.",
  NUMBER_UNAVAILABLE: "The form passed its checks. A request number is unavailable, so preparation is on hold.",
  DRAFT_PREPARED: "Draft ready for review. Nothing has been submitted.",
};

function node<K extends keyof HTMLElementTagNameMap>(tag: K, text = "") {
  const el = document.createElement(tag);
  el.textContent = text;
  return el;
}
function button(text: string, action: () => void) {
  const b = node("button", text);
  b.type = "button";
  b.addEventListener("click", () => { if (b.isConnected && !b.disabled) action(); });
  return b;
}

function answerControl(field: Field) {
  const choices = field === "ageAtCreation" ? [["ADULT", "Yes"], ["MINOR", "No"]] :
    field === "medium" ? [["IMAGE", "Image"], ["VOICE", "Voice"]] :
    field === "private" || field === "consent" ? [["yes", "Yes"], ["no", "No"]] : undefined;
  let control: HTMLSelectElement | HTMLInputElement;
  if (choices) {
    control = node("select");
    control.add(new Option("Unsure / leave unanswered", ""));
    for (const [value, title] of choices) control.add(new Option(title, value));
  } else {
    control = node("input");
    control.maxLength = 300;
    control.spellcheck = false;
  }
  control.name = field;
  return control;
}

export function draftPanel(desk: Desk, reads: ReturnType<typeof createPublicLookup>, ledger: ReadLedger,
  resetSignal: () => ResetSignal, sessions: LoginMap, runtime?: DraftRuntime, summary?: LiveCase,
  refreshLookup?: () => void, progress?: ReturnType<typeof caseProgress>) {
  const area = element("#drafts");
  let closed = false;
  let running = false;
  const checking = new Map<Site, Promise<void>>();
  const choices = new Map<Site, HTMLInputElement>();
  const attempted = new WeakMap<AbortSignal, Set<string>>();
  const channel = runtime && !runtime.issue ? reportChannel(runtime.siteWindow) : undefined;
  const approving = new Set<string>();
  const stopped = new Set<string>();
  function changed() { queueMicrotask(() => { if (!closed) draw(running); }); }
  const reports = reportFlow({ remaining: runtime?.reportLimit ?? 12, usage: ledger.purposes,
    availableMs: ledger.remainingMs, resetSignal, changed });
  const deliveries = node("div");
  function updateDeliveries() {
    queueMicrotask(() => { if (!closed && deliveries.isConnected) showDeliveries(); });
  }
  const statuses = reportRows({ sessions, peer: runtime?.siteWindow, usage: ledger.purposes,
    restored: false, changed: updateDeliveries, summary });
  const book = draftBook(desk, {
    occupied: reports.occupied,
    number: channel && (async (view, signal) => {
      if (reports.occupied(view.service + "/" + view.postId)) return;
      const ms = ledger.remainingMs();
      if (ms <= 0) return;
      const action = { site: view.site, purpose: "REPORT" as const, requestId: "",
        expires: Date.now() + ms, valid: () => ledger.remainingMs() > 0 && !signal.aborted && !view.signal.aborted };
      if (!ledger.purposes.prepare(action, "session")) return;
      return channel.number(view, signal, () => ledger.purposes.prepare(action, "number"), ms);
    }),
    issue: runtime?.issue, suggest: runtime?.suggest,
    preview: async (where, signal) => {
      if (!runtime || !runtime.siteWindow(where.site)) return;
      return reads.reportContext(where.site, signal, (stop, life) => readPreview(runtime.siteWindow, where, stop, life));
    },
    refresh: reads.refreshVideo,
    changed,
  });

  function prepare(site: Site, retry = false, automatic = false, onlyRef?: string) {
    if (closed || running || checking.has(site) || !book.allowed(site)) return;
    const signal = desk.access(site)?.signal;
    if (!signal) return;
    // Each job belongs to the exact grant that started it. A quick withdrawal
    // and opt-in on the same site must never revive an older job.
    const job: Promise<void> = Promise.resolve().then(async () => {
      if (closed || signal.aborted || checking.get(site) !== job) return;
      const items = book.review().list.filter(item => item.site === site && (!onlyRef || item.ref === onlyRef));
      const seen = attempted.get(signal) ?? new Set<string>();
      attempted.set(signal, seen);
      for (const item of items) {
        if (closed || signal.aborted || checking.get(site) !== job || !book.allowed(site)) break;
        // A later search on the other site must not retry a failed preview.
        // A new version, an explicit correction or a manual recheck can run.
        const key = JSON.stringify([item.ref, item.version]);
        if (automatic && (item.reasonCode !== "DRAFT_NOT_READY" || seen.has(key))) continue;
        if (item.reasonCode === "DRAFT_NOT_READY") seen.add(key);
        await book.prepare(item.ref, retry);
      }
    }).finally(() => {
      if (checking.get(site) === job) {
        checking.delete(site);
        draw(running);
      }
    });
    checking.set(site, job);
    draw(running);
  }

  function withdraw(site: Site) {
    checking.delete(site);
    const signal = desk.access(site)?.signal;
    if (signal) attempted.delete(signal);
    statuses.stop(site);
    book.withdraw(site);
  }

  // Merely drawing results must never start or repeat a site request.
  function prepareAllowed() {
    if (closed || running || (!book.allowed("SOCIAL") && !book.allowed("VIDEO"))) return;
    const pending = book.review().list.filter(item => book.allowed(item.site) && item.reasonCode === "DRAFT_NOT_READY");
    for (const site of new Set(pending.map(item => item.site))) prepare(site, false, true);
  }

  function preparationChoice(site: Site, settled: (preparing: boolean) => boolean) {
    const signal = desk.access(site)?.signal;
    if (!runtime || !signal || signal.aborted) return;
    const label = node("label");
    const choice = node("input");
    choice.type = "checkbox";
    choice.dataset.prepareSite = site;
    choice.checked = book.allowed(site);
    choices.set(site, choice);
    choice.onchange = () => {
      if (closed || !choice.isConnected || signal.aborted || desk.access(site)?.signal !== signal) return;
      if (!choice.checked) withdraw(site);
      else if (book.allow(site) && !running && settled(checking.size > 0)) prepare(site);
      draw(running);
    };
    label.append(choice, " Also prepare reports on " + names[site] +
      " after the search. This allows previews, forms and temporary request numbers. You approve each report before sending.");
    return label;
  }

  // Keep edits only while the same live receipt asks for the same missing fields.
  type LocalAnswers = { edits: Record<string, string>; checked: Record<string, string | boolean> };
  const supplements = new Map<string, LocalAnswers>();
  function showDeliveries() {
    const active = new Set<string>();
    deliveries.replaceChildren();
    const allAttempts = reports.attempts();
    const attempts = allAttempts.filter(row => {
      const { site, account } = row.attempt;
      if (site !== "VIDEO" && site !== "SOCIAL") return false;
      const login = verifiedLogin(sessions, site);
      return !!login && account === login.account && login.space === row.space;
    });
    const boardAttempts: BoardAttempt[] = [];
    for (const row of attempts) {
      const { requestId, target } = row.attempt;
      const delivery = originalReport(row);
      const { site, caseId } = row.attempt;
      if (site !== "VIDEO" && site !== "SOCIAL") continue;
      const boardRow: BoardAttempt = { site, target, pending: !row.result };
      boardAttempts.push(boardRow);
      const pair = { site, requestId } as const;
      if (!row.result) summary?.book.observe(row);
      summary?.refresh();
      const line = node("article");
      line.dataset.request = requestId;
      line.append(node("strong", target + " · Demo report"), node("p", "Original number · " + requestId));
      if (!row.result) line.append(node("p", "Sending…"));
      else if (!delivery) line.append(node("p", "Inconsistent report record. Check on the site."));
      else {
        statuses.draw(line, caseId, pair, row);
        const latest = statuses.value(pair);
        if (latest) {
          boardRow.delivery = latest;
          boardRow.previous = statuses.previous(pair);
          progress?.delivery(allAttempts.indexOf(row), site, latest, boardRow.previous);
        }
        if (latest?.entry.code === "NEED_INFO" && report(row.body)) {
          const entry = latest.entry;
          const body = row.body;
          const baseline = book.supplement(target, body, entry);
          const id = JSON.stringify([site, requestId, entry.receiptId, entry.revision, baseline?.questions]);
          const prior: LocalAnswers = supplements.get(id) ?? { edits: {}, checked: {} };
          const { edits, checked: local } = prior;
          const panel = node("section");
          line.append(panel);
          function renderSupplement() {
            panel.replaceChildren();
            if (closed || statuses.value(pair)?.entry !== entry) return;
            const prepared = book.supplement(target, body, entry, local);
            if (!baseline || !prepared) {
              supplements.delete(id);
              panel.append(node("p", "Check the request directly on the site. The original details could not be verified."));
              return;
            }
            active.add(id);
            supplements.set(id, prior);
            panel.append(node("p", "Supplement requested. Preparation stays on this device. No reply or new report is sent."));
            if (!prepared.questions.length) {
              panel.append(node("p", Object.keys(local).length ?
                "Details prepared on this device. Complete the follow-up directly on the demo site." :
                "The requested details are already available. No new answers needed."));
              return;
            }
            const form = node("form");
            form.autocomplete = "off";
            const fields = prepared.questions as Field[];
            const controls = fields.map(field => {
              const label = node("label", prompts[field]);
              const control = answerControl(field);
              control.value = edits[field] ?? "";
              control.oninput = () => { edits[field] = control.value; };
              label.append(control);
              form.append(label);
              return control;
            });
            form.append(node("button", "Check locally"));
            form.onsubmit = event => {
              event.preventDefault();
              if (!form.isConnected || running || checking.size || closed) return;
              fields.forEach((field, i) => {
                const value = controls[i].value.trim();
                if (value) local[field] = field === "consent" ? value === "yes" : value;
                delete edits[field];
                controls[i].value = "";
              });
              renderSupplement();
            };
            panel.append(form);
          }
          renderSupplement();
        }
        if (latest && reports.canRelease(row.attempt, latest.entry))
          line.append(button("Review a new draft", () => {
            if (closed || !line.isConnected || statuses.value(pair) !== latest) return;
            reports.release(row.attempt, latest.entry);
            if (reports.occupied(target)) return;
            reads.reopenTarget(site, target);
            refreshLookup?.();
            const ref = book.review().list.find(i => i.target === target)?.ref;
            if (ref) book.discardNumber(ref, requestId);
            if (book.allowed(site) && !running && !checking.has(site)) void prepare(site, true);
            else draw(running);
          }));
      }
      deliveries.append(line);
    }
    for (const key of supplements.keys()) if (!active.has(key)) supplements.delete(key);
    paintAttempts(boardAttempts);
    statuses.save(deliveries, allAttempts);
  }

  // A local similarity result can prompt a question, never supply the answer.
  // A response here applies to one post version, even in a multi-site case.
  function describeMatch(site: Site, ref: string, target: string, version: number) {
    const form = node("form");
    form.autocomplete = "off";
    const field = node("label", "What was altered in this post?");
    const input = node("textarea");
    input.name = "postChange";
    input.rows = 2;
    input.maxLength = 300;
    input.spellcheck = false;
    const feedback = node("p", "Only for this post. Leave blank if unsure. Nothing will be sent.");
    feedback.setAttribute("role", "status");
    const confirm = node("button", "Check this post");
    confirm.disabled = running || checking.has(site);
    field.append(input);
    form.append(field, feedback, confirm);
    form.onsubmit = event => {
      event.preventDefault();
      if (!form.isConnected || running || checking.has(site) || closed || !book.allowed(site)) return;
      const change = input.value.trim();
      if (!describesChange(change)) {
        feedback.textContent = "Describe the change you can confirm, or leave this post on hold.";
        input.focus();
        return;
      }
      const current = desk.formSource(ref);
      if (!current?.canDescribe || current.row.version !== version || current.target !== target || reports.occupied(target)) return;
      input.value = "";
      book.edit(ref, "change", change, false);
      void prepare(site, false, false, ref);
    };
    return form;
  }

  function draw(busy: boolean) {
    if (closed) return;
    running = busy;
    for (const [site, choice] of choices) choice.checked = book.allowed(site);
    area.replaceChildren();
    const { list, questions } = book.review();
    if (summary) {
      for (const item of list) summary.bind(item.site);
      summary.book.review(list);
      summary.refresh();
    }
    const attempts = reports.attempts();
    area.hidden = !list.length && !attempts.length;
    area.append(deliveries);
    const posts = list.filter(item => !reports.occupied(item.target) && !!verifiedLogin(sessions, item.site) &&
      (!summary || summary.bind(item.site)));
    paintDrafts(posts.map(item => ({
      site: item.site, target: item.target, allowed: book.allowed(item.site), checking: checking.has(item.site),
      outcome: item.outcome === "READY" && !item.draft ? "HELD" : item.outcome,
      reasonCode: item.outcome === "READY" && !item.draft ? "DRAFT_NOT_READY" : item.reasonCode,
      questions: item.questions,
    })));
    if (!busy && !checking.size && !approving.size) {
      const items = posts.filter(item => book.allowed(item.site));
      const count = (outcome: typeof items[number]["outcome"]) => items.filter(item => item.outcome === outcome).length;
      progress?.drafts({
        prepare: [...new Set(posts.filter(item => !book.allowed(item.site)).map(item => item.site))],
        questions: questions.length, invalid: items.some(item => item.reasonCode === "INVALID_FIELDS"),
        ready: items.filter(item => item.outcome === "READY" && item.draft).length,
        held: count("HELD"), excluded: count("EXCLUDED"), guidance: count("UNAVAILABLE"),
      });
    }
    showDeliveries();
    if (area.hidden) return;
    if (!list.some(item => !reports.occupied(item.target))) return;
    area.append(node("h2", "Prepare reports"), node("p",
      "Each site checks its posts and prepares temporary report numbers. Your answers and photos stay here. You approve each report separately."));
    for (const site of new Set(list.map(item => item.site))) {
      if (!book.allowed(site)) {
        const allow = button("Allow " + names[site] + " preparation", () => {
          if (!running && book.allow(site)) void prepare(site);
        });
        allow.className = "prepare-report";
        allow.disabled = running;
        area.append(allow);
      } else {
        area.append(button("Withdraw " + names[site] + " preparation", () => { withdraw(site); draw(running); }));
        const again = button(checking.has(site) ? "Checking…" : "Recheck " + names[site], () => void prepare(site, true));
        again.disabled = checking.has(site) || busy;
        area.append(again);
        const exceptions = node("details");
        exceptions.append(node("summary", "Update account exceptions for " + names[site]));
        const label = node("label", "Only if you gave permission to specific accounts, list all their handles, separated by commas.");
        const aliases = node("input");
        aliases.autocomplete = "off";
        aliases.spellcheck = false;
        label.append(aliases);
        aliases.addEventListener("input", () => aliases.setCustomValidity(""));
        exceptions.open = list.some(i => i.site === site && i.reasonCode === "CHECK_EXCEPTIONS");
        const update = button("Update exceptions", () => {
          if (running || checking.has(site)) return;
          const values = aliases.value.split(",").map(x => x.trim().replace(/^@/, "")).filter(Boolean);
          if (values.some(value => !/^[A-Za-z0-9_.]{1,30}$/.test(value))) {
            aliases.setCustomValidity("Check each account name.");
            aliases.reportValidity();
            return;
          }
          aliases.value = "";
          book.exceptAccounts(site, values);
          void prepare(site);
        });
        update.disabled = aliases.disabled = running || checking.has(site);
        exceptions.append(label, update);
        area.append(exceptions);
      }
    }
    const counts: Record<string, number> = {};
    for (const item of list) {
      if (reports.occupied(item.target)) continue;
      counts[item.outcome] = (counts[item.outcome] ?? 0) + 1;
    }
    area.append(node("p", "Ready: " + (counts?.READY ?? 0) + " · Waiting: " + (counts?.WAITING ?? 0) +
      " · On hold: " + (counts?.HELD ?? 0) + " · Guidance: " + (counts?.UNAVAILABLE ?? 0) +
      " · Excluded: " + (counts?.EXCLUDED ?? 0)));
    const deferred = node("details");
    const sorted = [...list].sort((a, b) => Number(b.outcome === "READY") - Number(a.outcome === "READY"));
    for (const item of sorted) {
      const { site, ref, target, version } = item;
      if (!book.allowed(site) || reports.occupied(target)) continue;
      const box = node("article");
      box.dataset.target = target;
      box.dataset.outcome = item.outcome;
      const source = desk.formSource(ref);
      if (!source || source.row.version !== version || source.target !== target) continue;
      const who = source.post.alias ? " · @" + source.post.alias : "";
      box.append(node("strong", names[site] + " · " + target + " · v" + version + who));
      if (source.discovery && item.outcome !== "EXCLUDED" && source.match) {
        box.append(node("p", source.matchedCopy
          ? source.applicable ? "This copy is linked to the material you confirmed." : "This looks similar to your photo. It may be a different image."
          : "A face looks similar. This alone cannot establish what happened."));
        const link = node("a", "Open this post on " + names[site] + " ↗");
        link.href = siteOrigin(site) + "/#post/" + target;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        box.append(link);
      }
      if (source.canDescribe && item.reasonCode === "INSUFFICIENT_EVIDENCE") {
        box.append(describeMatch(site, ref, target, version));
      } else box.append(node("p", explain[item.reasonCode] ?? "Preparation paused."));
      if (item.outcome === "UNAVAILABLE") {
        const link = node("a", "How to report directly on " + names[site]);
        link.href = siteOrigin(site) + "/#report/" + target + "/" + version;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        box.append(node("p", "No report was submitted automatically."), link);
      }
      if (item.reasons.length > 1 || item.reasons.some(type => type !== item.reason)) {
        box.append(node("p", "Supported evidence: " + item.reasons.join(", ") + "." +
          (item.reason && item.reasons.includes(item.reason) ? " Proposed category: " + item.reason + "." : "") +
          " Each report uses one reason. Changing it changes the category and may change the form."));
        for (const type of item.reasons) {
          if (type !== item.reason && (type === "IMPERSONATION" ? site !== "VIDEO" : !item.questions.length)) {
            box.append(button("Use " + type, () => { if (book.choose(ref, type)) void prepare(site); }));
          }
        }
      }
      if (item.draft) box.append(node("p", "Form " + item.draft.formId + " · " + item.draft.category +
        " · Request " + item.draft.requestId));
      const { draft, expiresAt, answerVersion } = item;
      if (channel && draft && expiresAt && answerVersion !== undefined) {
        const { requestId } = draft;
        const send = button(approving.has(ref) ? "Checking this report…" : "Approve and send demo report", () => {
          if (!send.isConnected || send.disabled || approving.has(ref)) return;
          approving.add(ref);
          send.disabled = true;
          stopped.delete(ref);
          function read() {
            const active = book.approve(ref, draft!, answerVersion!);
            if (!active) return;
            const { once, binding, body, signal, grantRecord, expiresAt, preview } = active;
            if ("kind" in body || !preview.peer || preview.peer.closed || runtime?.siteWindow(site) !== preview.peer) return;
            return { approval: { once, binding, body }, signal, grantRecord, expiresAt, preview, space: preview.space };
          }
          const reset = resetSignal();
          void reports.submit(read, async signal => {
            const current = read();
            return current && channel.open(current.preview, requestId, signal);
          }).then(result => {
            if (!closed && !reset.fired() && result.state === "STOP") { stopped.add(ref); book.discardNumber(ref, requestId); }
          }).finally(() => { approving.delete(ref); changed(); });
        });
        send.className = "approve-report";
        send.disabled = busy || checking.has(site) || approving.has(ref) || !reports.remaining() || Date.now() >= expiresAt;
        box.append(node("p", "Demo only. No real report is filed with a service or authority."),
          node("p", "Account " + item.account + " · Only the post number, form, category and request number above go to " + names[site] + "."),
          node("p", "Photos, statements and answers stay on this device. Review by " + new Date(expiresAt).toLocaleTimeString() + "."),
          send);
      } else if (stopped.has(ref)) box.append(node("p", "Not sent. Recheck the site and approve a fresh draft."));
      const edits = item.editable.filter(name => !item.questions.includes(name));
      if (edits.length) {
        const details = node("details");
        details.append(node("summary", "Correct or clear details"));
        for (const field of edits) details.append(button("Clear " + labels[field], () => {
          book.edit(ref, field, null);
          void prepare(site);
        }));
        box.append(details);
      }
      // Preserve every result. Keep actionable rows, questions and
      // receipts ahead of a long list of non-actionable review outcomes.
      if (list.length > 5 && ["HELD", "EXCLUDED"].includes(item.outcome) &&
          !item.questions.length && !box.querySelector("button, input, textarea")) deferred.append(box);
      else area.append(box);
    }
    if (deferred.childElementCount) {
      deferred.prepend(node("summary", "On hold or excluded (" + deferred.childElementCount + ")"));
      area.append(deferred);
    }
    if (busy || checking.size || !questions.length) return;
    const form = node("form");
    form.autocomplete = "off";
    const save: (() => void)[] = [];
    for (const { field, targets, refs } of questions) {
      const label = node("label", targets.join(", ") + " — " + prompts[field]);
      const control = answerControl(field);
      if (list.some(i => refs.includes(i.ref) && i.reasonCode === "INVALID_FIELDS")) control.setAttribute("aria-invalid", "true");
      label.append(control);
      form.append(label);
      save.push(() => {
        const value = control.value.trim();
        if (value) book.edit(refs[0], field, field === "consent" || field === "private" ? value === "yes" : value);
        control.value = "";
      });
    }
    form.append(node("button", "Check my answers"));
    form.addEventListener("submit", event => {
      event.preventDefault();
      if (closed || !form.isConnected || running || checking.size) return;
      save.forEach(apply => apply());
      for (const site of new Set(list.map(item => item.site))) void prepare(site);
    });
    area.append(form);
  }

  return { draw, preparationChoice, prepareAllowed, pending: () => checking.size ? Promise.all(checking.values()) : undefined,
    occupied: reports.occupied, stop: withdraw, reset() {
    checking.clear();
    choices.clear();
    stopped.clear();
    supplements.clear();
    statuses.stop();
    book.withdraw("SOCIAL");
    book.withdraw("VIDEO");
  }, close() {
    closed = true;
    checking.clear();
    choices.clear();
    supplements.clear();
    statuses.close();
    book.close();
    area.replaceChildren();
    area.hidden = true;
  } };
}
