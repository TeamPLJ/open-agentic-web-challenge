import { decidingWithdrawal } from "../../decision.ts";
import { reviewStatus } from "../review-request.ts";
import { changeField, changeHint, unconfirmed } from "./change-help.ts";
import { showAllowance } from "./allowance-controls.ts";
import { materialOptions } from "../material-review.ts";
import { draftText, pendingApproval, postQuestions, reviewQueue, type ReviewItem } from "./scoped-answers.ts";
import { draftCard, confirmedAttempt, paintDrafts, paintAttempts, type BoardAttempt } from "./case-board.ts";
import type { caseProgress } from "./case-progress.ts";
import { verifiedLogin, type LiveCase } from "./live-case.ts";
import { draftBook, type Display, type Ports } from "../../drafting/book.ts";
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

// A completed decision belongs to the pending posts. Keep the full evidence
// snapshot separately to reject stale in-flight calls, even on a receipt.
export function reviewDecision(rows:readonly (readonly (readonly unknown[])[])[], pending:ReadonlySet<string>,
  facts:readonly {ref:string}[], getGoal:()=>unknown) {
  const evidence=[rows.map(group=>group.filter(([ref])=>typeof ref==="string" && pending.has(ref))),
    facts.map(({ref,...fact})=>fact)];
  // A confirmed refocus commits to the session before this form redraws.
  // Read its goal at dispatch and again when checking a pending answer.
  return ()=>JSON.stringify([evidence,getGoal()]);
}

export type DraftRuntime = {
  draft?:import("../../drafting/drafter.ts").Drafter;
  reviewRequest?: import("../types.ts").ChatSession["reviewRequest"];
  siteWindow: SiteWindow;
  issue?: Ports["issue"];
  reportLimit?: number;
  suggest?: Ports["suggest"];
};
const names = { SOCIAL: "Weave", VIDEO: "Frame" };
const prompts: Record<Field, string> = {
  operator: "Is this account run by someone else posing as you without your permission?",
  private: "Is this private intimate material?",
  ageAtCreation: "Were you an adult when this material was created?",
  consent: "Did you allow this material to be shared publicly in these posts?",
  description: "Briefly describe the harm.",
  medium: "Which part of the video was affected?",
  change: changeHint,
  timeRange: "When does the scene start in this video? (mm:ss)",
};
const labels: Record<Field, string> = {
  operator: "account operator",
  private: "private material", ageAtCreation: "age at creation", consent: "sharing permission",
  description: "description", change: "alteration", medium: "medium", timeRange: "start time",
};
const explain: Record<string, string> = {
  AGE_RESTRICTION: "You were under 18 when this material was created. This form is unavailable.",
  PUBLICATION_ALLOWED: "You allowed this publication. This reporting route is unavailable.",
  NO_SUPPORTED_FORM: "This service has no supported form for this reason.",
  CHECK_EXCEPTIONS: "Your earlier exceptions were cleared. Confirm the current list before preparing reports.",
  EXCEPTION: "Excluded under your account or publication permissions.",
  REVIEW_EXCLUDED: "Outside your current review criteria. No draft will be prepared for this post.",
  REVIEW_UNKNOWN: "The site label needed for your review criteria is missing. This post is on hold.",
  INSUFFICIENT_EVIDENCE: "There is insufficient evidence for this post.",
  CHOOSE_REASON: "Choose a category below to prepare one report for this post.",
  DRAFT_MODEL_HELD: "This post has no verified draft. Review its facts and form, then retry this post or withdraw preparation. AI charges may apply.",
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
// Render the same immutable snapshot that the approval callback will revalidate.
// Neither the generated wording nor the surrounding case details are body fields.
export function reportReview(item: Pick<Display,"site"|"target"|"version"|"account"|"request">,
    draft: NonNullable<Display["draft"]>, expiresAt:number) {
  const destination = names[item.site];
  const head = node("header");
  head.className = "report-destination";
  head.append(node("h3","Review your report to " + destination),
    node("p","Account " + item.account + " · " + item.target + " · v" + item.version + " · " + draft.category),
    node("p","Review by " + new Date(expiresAt).toLocaleString("en-US",{dateStyle:"medium",timeStyle:"long"}) + "."));
  const columns = node("div");
  columns.className = "report-comparison";
  const review = node("section");
  review.append(node("h4","For your review"),
    item.request ? node("blockquote",item.request) : node("p","No AI wording was generated for this report."),
    node("p","The site does not receive this wording, your photos, statement or private answers. Chat messages go to your AI provider."));
  const send = node("section");
  const fields = node("dl");
  for (const [label,value] of [["Post ID",draft.postId],["Form ID",draft.formId],["Category",draft.category],["Request ID",draft.requestId]]) {
    fields.append(node("dt",label),node("dd",value));
  }
  send.append(node("h4","What " + destination + " will receive"),fields);
  columns.append(review,send);
  return {head,columns};
}

function button(text: string, action: () => void) {
  const b = node("button", text);
  b.type = "button";
  b.addEventListener("click", () => { if (b.isConnected && !b.disabled) action(); });
  return b;
}

function answerControl(field: Field, editedPost = false) {
  const choices = field === "ageAtCreation" ? [["ADULT", "Yes"], ["MINOR", "No"]] :
    field === "medium" ? [["IMAGE", "Image"], ["VOICE", "Voice"]] :
    field === "operator" || field === "private" || field === "consent" ? [["yes", "Yes"], ["no", "No"]] : undefined;
  let control: HTMLSelectElement | HTMLInputElement;
  if (choices) {
    control = node("select");
    control.add(new Option("Unsure / leave unanswered", ""));
    for (const [value, title] of choices) control.add(new Option(title, value));
    if (field === "consent" && editedPost)
      control.add(new Option("Only the original. I did not allow publication of this edited version.", "originalOnly"));
  } else {
    control = node("input");
    control.spellcheck = false;
  }
  control.name = field;
  return control;
}

// A completed negative is final only if no other check remains for this post.
// The checks panel counts every check. The board shows one reason per post.
export function comparisonStatus(
  performed: readonly {candidateRef:string;result:string;finding?:{recheck:boolean}}[],
  skipped: readonly {candidateRef:string;reason:string;review?:"HUMAN"|"QUALITY"}[],
) {
  const status=new Map<string,"NEGATIVE"|"HUMAN"|"QUALITY"|"ERROR">();
  for (const c of performed) if (c.result==="NO_MATCH" || c.result==="NO_FACE") status.set(c.candidateRef,"NEGATIVE");
  for (const c of performed) if (c.result==="MATCH" || c.finding?.recheck) status.delete(c.candidateRef);
  for (const c of skipped) {
    const ref=c.candidateRef;
    if (status.get(ref)==="NEGATIVE") status.delete(ref);
    if (c.reason==="ERROR") status.set(ref,"ERROR");
    else if (c.review && status.get(ref)!=="ERROR" && status.get(ref)!=="HUMAN") status.set(ref,c.review);
  }
  return status;
}

export function draftPanel(desk: Desk, reads: ReturnType<typeof createPublicLookup>, ledger: ReadLedger,
  resetSignal: () => ResetSignal, sessions: LoginMap, runtime?: DraftRuntime, summary?: LiveCase,
  refreshLookup?: () => void, progress?: ReturnType<typeof caseProgress>, onReview?:(restart?:boolean)=>void,
  advisor?: {ready:()=>boolean; canReviewBio?:()=>boolean; bio?:(profile:string,signal:AbortSignal)=>Promise<boolean>; relate:ReturnType<typeof import("../case-model.ts").caseModel>["relate"]}) {
  const area = element("#drafts");
  function refocusReview() {
    if(!closed && !running && !checking.size) {
      draw(false);
      refreshLookup?.(); // Rebind any held-review controls to this site.
    }
  }
  area.addEventListener?.("review-focus",refocusReview);
  const review = reviewQueue();
  let activeRequest=runtime?.reviewRequest?.();
  let closed = false;
  let running = false;
  const checking = new Map<Site, Promise<void>>();
  const reviews = new Map<Site,AbortController>();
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
    issue: runtime?.issue, suggest: (where,reasons) =>
      runtime?.suggest?.(where,reasons) ?? review.suggest(where.service+"/"+where.postId,where.version,reasons),
    reviewStatus: post=>reviewStatus(runtime?.reviewRequest?.()?.only,post),
    preview: async (where, signal) => {
      if (!runtime || !runtime.siteWindow(where.site)) return;
      return reads.reportContext(where.site, signal, (stop, life) => readPreview(runtime.siteWindow, where, stop, life));
    },
    refresh: reads.refreshVideo,
    changed,
  });

  function bioOffer(ref:string) {
    if (advisor?.bio && advisor.canReviewBio?.() && advisor.ready() && document.querySelector("main")?.dataset.thread==="true")
      return desk.reviewBio(ref);
  }

  function prepare(site: Site, retry = false, automatic = false, only?: Pick<Display,"ref"|"target"|"version"> & {held?:boolean}) {
    if (decidingWithdrawal() || closed || running || !ledger.allows(site) || checking.has(site) || !book.allowed(site)) return;
    const signal = desk.access(site)?.signal;
    if (!signal) return;
    // Each job belongs to the exact grant that started it. A quick withdrawal
    // and opt-in on the same site must never revive an older job.
    const job: Promise<void> = Promise.resolve().then(async () => {
      if (closed || signal.aborted || checking.get(site) !== job) return;
      const items = visibleReview().list.filter(item => item.site === site && (!only ||
        (item.ref===only.ref && item.version===only.version && item.target===only.target && (!only.held || item.reasonCode==="DRAFT_MODEL_HELD"))));
      const seen = attempted.get(signal) ?? new Set<string>();
      attempted.set(signal, seen);
      for (const item of items) {
        if (decidingWithdrawal() || closed || signal.aborted || checking.get(site) !== job || !book.allowed(site)) break;
        // A later search on the other site must not retry a failed preview.
        // A new version, an explicit correction or a manual recheck can run.
        if (item.reasonCode==="REVIEW_EXCLUDED" || item.reasonCode==="REVIEW_UNKNOWN" ||
            (!retry && item.reasonCode==="DRAFT_MODEL_HELD")) continue;
        const key = JSON.stringify([item.ref, item.version]);
        const offer=bioOffer(item.ref);
        if (automatic && ((!offer && item.reasonCode !== "DRAFT_NOT_READY") || seen.has(key))) continue;
        if (offer || item.reasonCode === "DRAFT_NOT_READY") seen.add(key);
        if (offer && advisor?.bio) {
          let life=reviews.get(site);
          if (!life) reviews.set(site,life=new AbortController());
          const scope=AbortSignal.any([signal,life.signal]);
          const live=()=>!scope.aborted && !closed && checking.get(site)===job &&
            book.allowed(site) && ledger.allows(site) && advisor.ready() && !!advisor.canReviewBio?.() &&
            document.querySelector("main")?.dataset.thread==="true";
          try {
            const accepted=await ledger.run(scope,async()=>{
              if (!live()) return false;
              ledger.internal("planning","Normalizer",site);
              return advisor.bio!(offer.profile,scope);
            });
            if (accepted && live()) offer.confirm(scope);
          } catch { /* Failed profile review cannot authorize an allegation. */ }
          if (!live()) break;
        }
        if (decidingWithdrawal()) break;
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
    reviews.get(site)?.abort();
    reviews.delete(site);
    checking.delete(site);
    const signal = desk.access(site)?.signal;
    if (signal) attempted.delete(signal);
    statuses.stop(site);
    book.withdraw(site);
  }

  // Merely drawing results must never start or repeat a site request.
  function prepareAllowed() {
    if (closed || running || (!book.allowed("SOCIAL") && !book.allowed("VIDEO"))) return;
    const pending = visibleReview().list.filter(item => book.allowed(item.site) && (item.reasonCode === "DRAFT_NOT_READY" || !!bioOffer(item.ref)));
    for (const site of new Set(pending.map(item => item.site))) prepare(site, false, true);
  }

  function allowPreparation(site:Site) {
    const draft=runtime?.draft;
    if (document.querySelector("main")?.dataset.thread!=="true") return book.allow(site);
    if (!draft) return false;
    return book.allow(site,(input,signal,stillCurrent,failed)=>ledger.run(signal,async()=>{
      if (!stillCurrent() || signal.aborted || closed || !book.allowed(site) || !ledger.allows(site) ||
          document.querySelector("main")?.dataset.thread!=="true") return;
      ledger.internal("planning","Drafter",site);
      return draft(input,signal,stillCurrent,failed);
    }));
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
      else if (allowPreparation(site) && !running && settled(checking.size > 0)) prepare(site);
      draw(running);
    };
    label.className = "preparation-choice";
    label.append(choice, " Also prepare reports on " + names[site] +
      " after the search. This allows previews, forms and temporary request numbers. You approve each report before sending." +
      (runtime.draft ? " In AI chat, your provider receives the service, eligible report categories, form IDs and the kinds of evidence you confirmed for this post. It also receives your category choice or, if you have not chosen one, an available AI suggestion. The draft must respect your choice. Your original statement, name and photos stay out of the draft request. For model-assisted review it may use public post excerpts, which may include names, to choose and write questions. With your investigation permission, it may also review a public bio with the claimed name masked. Charges may apply." : ""));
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
      return !!login && account === login.account && login.space === row.space && (!summary || summary.bind(site));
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
      line.dataset.receiptSite = site;
      line.append(node("strong", names[site] + " · " + target + " · Demo report"), node("p", "Original request number · " + requestId));
      if (!row.result) line.append(node("p", "Sending…"));
      else if (!delivery) line.append(node("p", "Inconsistent report record. Check on the site."));
      else {
        statuses.draw(line, caseId, pair, row);
        const latest = statuses.value(pair);
        if (latest) {
          boardRow.delivery = latest;
          boardRow.previous = statuses.previous(pair);
          if (!boardRow.previous && confirmedAttempt(boardRow)) {
            line.dataset.confirmed = "true";
            line.prepend(node("h3", names[site] + " received your demo report"));
            line.append(node("p", "A receipt confirms delivery. It does not verify removal."));
          }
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
            const post = visibleReview().list.find(i => i.target === target);
            if (post) book.discardNumber(post.ref, requestId);
            if (post && book.allowed(site) && !running && !checking.has(site)) void prepare(site, true, false, post);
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
  function describeMatch(site: Site, ref: string, target: string, version: number,
    task: ReturnType<typeof review.next>) {
    const form = node("form");
    form.autocomplete = "off";
    const field = node("label", task.text!);
    const input = node("textarea");
    input.name = "postChange";
    input.rows = 2;
    input.spellcheck = false;
    const feedback = node("p", "Nothing will be sent.");
    feedback.setAttribute("role", "status");
    const confirm = node("button", "I confirm someone else made this change to this post without my permission");
    confirm.disabled = running || checking.has(site);
    field.append(input);
    const hold = button("Leave on hold", task.hold!);
    hold.dataset.holdPost = "";
    hold.disabled = confirm.disabled;
    form.append(field, feedback, confirm, hold);
    const current = () => {
      if (!form.isConnected || running || checking.has(site) || closed || !book.allowed(site) ||
          !verifiedLogin(sessions, site) || reports.occupied(target)) return false;
      const source = desk.formSource(ref);
      return !!source?.canDescribe && source.row.version === version && source.target === target;
    };
    postQuestions.set(input, { text: task.text!, postQuestion: task.postQuestion, current, proposal: task.proposal && {...task.proposal,
      refocus(confirmReview) {
        if (!onReview || !current() || input.value || offered!==task.proposal || !grouping(true)?.live()) return false;
        if (!confirmReview()) return false;
        draw(false);
        onReview(true);
        return true;
      }} });
    form.onsubmit = event => {
      event.preventDefault();
      if (!current()) return;
      const change = draftText("change", input.value, input.value.trim());
      if (!change) {
        feedback.textContent = changeHint + " " + unconfirmed;
        input.focus();
        return;
      }
      input.value = "";
      book.edit(ref, "change", change, false);
      void prepare(site, false, false, {ref,target,version});
    };
    return form;
  }

  // Local evidence identity. Never include it in a provider request.
  let rendered = "";
  let reviewSite:Site|undefined;
  let decisionFor = ()=>"";
  let offered: ReturnType<typeof review.next>["proposal"];
  let correcting=false;
  function visibleReview() {
    const snapshot = book.review();
    const visible = ({site}: {site:Site}) => !!verifiedLogin(sessions,site) && (!summary || summary.bind(site));
    const list = snapshot.list.filter(visible);
    const targets = new Map(list.map(row=>[row.ref,row.target]));
    const questions = snapshot.questions.flatMap(question=>{
      const refs=question.refs.filter(ref=>targets.has(ref));
      return refs.length ? [{field:question.field,refs,targets:refs.map(ref=>targets.get(ref)!)}] : [];
    });
    const materialGroups = snapshot.materialGroups.flatMap(group=>{
      const members=group.members.filter(row=>targets.has(row.ref));
      return members.length>1 ? [{...group,members}] : [];
    });
    const related=(snapshot.related ?? []).filter(group=>group.members.every(visible));
    return {...snapshot,list,questions,materialGroups,related,coverage:snapshot.coverage.filter(visible)};
  }

  function evidence({coverage,list}:ReturnType<typeof book.review>, follow:Set<string>) {
    return JSON.stringify(evidenceRows({coverage,list},follow));
  }
  function evidenceRows({coverage,list}:Pick<ReturnType<typeof book.review>,"coverage"|"list">, follow:Set<string>) {
    return [coverage.map(row=>[row.ref,row.target,row.version,row.state,follow.has(row.ref)]),
      list.map(item=>{
        const source=desk.formSource(item.ref);
        return [item.ref,item.version,source?.revision,source?.correctionRevision,source?.matchedCopy,
          book.reviewRevision(item.ref),item.answerVersion,item.reason,item.reasonCode,item.questions,book.allowed(item.site),
          !!verifiedLogin(sessions,item.site),review.deferred(item.ref,item.version)];
      })];
  }
  function outstanding() {
    const {performed,skipped}=reads.progress();
    const follow=new Set(skipped.map(check=>check.candidateRef));
    for(const check of performed) if(check.finding?.recheck) follow.add(check.candidateRef);
    return {performed,skipped,follow};
  }

  let relationJob:AbortController|undefined;
  function showRelations(snapshot:ReturnType<typeof visibleReview>) {
    const helper=advisor;
    if (!helper || running || checking.size) return;
    const {items,options}=materialOptions(snapshot);
    if (items.length<2 || !items.every(i=>book.allowed(i.site))) return;
    const before=evidence(snapshot,outstanding().follow);
    const section=node("section");
    section.dataset.materialReview="";
    const note=node("p","Your model can suggest which posts to review together. It receives media types and temporary labels for shared scope or a possible check. No pictures, answers or descriptions. Provider charges may apply.");
    const propose=button("Review connections with my model",()=>void run());
    section.append(note,propose);
    area.append(section);
    const current=()=>{
      if(closed || running || checking.size || !section.isConnected || !helper.ready())return false;
      const fresh=visibleReview();
      return before===evidence(fresh,outstanding().follow) &&
        JSON.stringify(materialOptions(fresh).options)===JSON.stringify(options);
    };
    async function run() {
      if(!helper || relationJob)return;
      if(!current()){
        note.textContent="Check your model connection and current permissions first.";
        return;
      }
      const owner=relationJob=new AbortController();
      const signals:AbortSignal[]=[owner.signal];
      for(const site of new Set(items.map(i=>i.site))){
        const grant=desk.access(site)?.signal;
        if(!grant || grant.aborted){
          relationJob=undefined;
          note.textContent="Permission has ended. Nothing was sent.";
          return;
        }
        signals.push(grant);
      }
      const signal=AbortSignal.any(signals);
      propose.disabled=true;
      note.textContent="Checking possible connections…";
      try {
        const advice=await ledger.run(signal,async()=>{
          if(signal.aborted || !current())return;
          ledger.internal("planning","Normalizer");
          return helper.relate(options,signal);
        });
        if (!advice || signal.aborted || !current()) return;
        const names=(ids:number[])=>ids.map(i=>items[i-1].target+" v"+items[i-1].version).join(", ");
        const messages=[
          ...(advice.unresolved ? ["Some suggestions could not be verified. Only independent suggestions are shown."] : []),
          ...advice.together.map(ids=>"Review together: "+names(ids)+"."),
          ...advice.confirm.map(ids=>"Check privately whether these are the same material: "+names(ids)+"."),
          ...(advice.separate.length?["Review separately: "+names(advice.separate)+"."]:[]),
        ];
        note.textContent=messages.join(" ")+" No answers or approvals were changed.";
      } catch {
        if(!signal.aborted && current())note.textContent="No reliable suggestion. Keep reviewing posts individually.";
      } finally {
        if(relationJob===owner)relationJob=undefined;
        if(section.isConnected && note.textContent==="Checking possible connections…")
          note.textContent="Review stopped. No suggestion was applied.";
        propose.disabled=false;
      }
    }
  }

  function draw(busy: boolean) {
    if (closed) return;
    const request=runtime?.reviewRequest?.();
    if (activeRequest!==request) {
      activeRequest=request;
      review.refocus();
    }
    running = busy;
    for (const [site, choice] of choices) choice.checked = book.allowed(site);
    area.replaceChildren();
    const snapshot = visibleReview();
    const { list, coverage, materialGroups } = snapshot;
    // Site navigation narrows the active questions. Explicit review limits
    // are applied to every draft in the book, including ready ones.
    const focus = area.dataset.focusSite;
    reviewSite=focus==="SOCIAL" || focus==="VIDEO" ? focus : undefined;
    const questions=focus ? snapshot.questions.filter(q=>q.refs.some(ref=>
      list.some(item=>item.ref===ref && item.site===focus))) : snapshot.questions;
    rendered = "";
    offered = undefined;
    if (summary) {
      for (const item of list) summary.bind(item.site);
      summary.book.review(list);
      summary.refresh();
    }
    const attempts = reports.attempts();
    const allowedSites = (["SOCIAL","VIDEO"] as const).filter(site=>book.allowed(site) && !!verifiedLogin(sessions,site));
    area.hidden = !list.length && !attempts.length && !allowedSites.length;
    area.append(deliveries);
    const posts = list.filter(item => !reports.occupied(item.target) && !!verifiedLogin(sessions, item.site) &&
      (!summary || summary.bind(item.site)));
    const states = new Map(coverage.map(row=>[row.ref,row.state]));
    const shown = new Set(posts.map(item=>item.ref));
    const extra = coverage.filter(row=>row.state!=="OCCUPIED" && !shown.has(row.ref) &&
      !reports.occupied(row.target) && verifiedLogin(sessions,row.site) && (!summary || summary.bind(row.site)));
    const checks = extra.length || coverage.some(row=>row.state==="QUESTION") ? outstanding() : undefined;
    const followUp = checks?.follow ?? new Set<string>();
    const comparison=comparisonStatus(checks?.performed ?? [],checks?.skipped ?? []);
    function questionState(item: Display) {
      if (review.deferred(item.ref,item.version)) return "DEFERRED" as const;
      const action=review.disposition(item.ref,item.version);
      return action==="GOAL" || action==="CONTEXT" ? action : "FACT" as const;
    }
    const cards: Parameters<typeof paintDrafts>[0] = posts.map(item => ({
      pending: states.get(item.ref)==="QUESTION" && item.reasonCode==="INSUFFICIENT_EVIDENCE" ?
        questionState(item) : undefined,
      site: item.site, target: item.target, allowed: book.allowed(item.site), checking: checking.has(item.site),
      outcome: item.outcome === "READY" && !item.draft ? "HELD" : item.outcome,
      reasonCode: item.outcome === "READY" && !item.draft ? "DRAFT_NOT_READY" : item.reasonCode,
      questions: item.questions,
    }));
    for (const row of extra) {
      const status=comparison.get(row.ref);
      if (row.state==="HELD" && status==="NEGATIVE") continue;
      const excluded = row.state==="EXCLUDED";
      cards.push({site:row.site,target:row.target,allowed:true,checking:false,questions:[],
        outcome:excluded?"EXCLUDED":"HELD",reasonCode:excluded?"EXCEPTION":"INSUFFICIENT_EVIDENCE",
        pending:excluded?undefined:status && status!=="NEGATIVE"?status:
          row.state==="UNVERIFIED"?"DETAIL":"COMPARE"});
    }
    paintDrafts(cards);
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
    showRelations(snapshot);
    for (const group of snapshot.related) {
      const note=node("section");
      note.dataset.materialConfirmation="";
      const targets=group.members.map(m=>m.target+" v"+m.version).join(", ");
      note.append(node("p",targets+" · "+(group.same ?
        "Same altered material confirmed. No publication was authorized. Reports remain separate." :
        "Your descriptions match. Only confirm if these posts show the same altered material and you authorized none of them. This stays on your device.")));
      const act=button(group.same?"Separate these posts":"Confirm same unauthorized material",()=>{
        if (!act.isConnected || !group.members.every(m=>verifiedLogin(sessions,m.site) && (!summary || summary.bind(m.site)))) return;
        if (group.same) group.separate(); else group.confirm();
        draw(running);
      });
      note.append(act);
      area.append(note);
    }
    if (!list.some(item => !reports.occupied(item.target))) {
      for (const site of allowedSites) {
        const controls = node("section");
        controls.dataset.preparationControls = site;
        controls.dataset.inChat = "";
        controls.append(node("p",names[site]+" preparation is enabled. There is no unsent report to prepare."),
          button("Withdraw " + names[site] + " preparation",()=>{ withdraw(site); draw(running); }));
        area.append(controls);
      }
      return;
    }
    area.append(node("h2", "Prepare reports"), node("p",
      "Each site checks its posts and prepares temporary report numbers. Your answers and photos stay here. You approve each report separately."));
    if (channel) showAllowance(area, "Report submissions", reports.allowance, changed,
      () => posts.some(item => ledger.allows(item.site)));
    for (const site of new Set([...allowedSites, ...list.map(item => item.site)])) {
      if (!book.allowed(site)) {
        const allow = button("Allow " + names[site] + " preparation", () => {
          if (!allow.hidden && !running && allowPreparation(site)) void prepare(site);
        });
        allow.className = "prepare-report";
        allow.dataset.site=site;
        allow.disabled = running;
        // In guided chat the conversation owns the explicit site request and
        // permission question. This local eligibility marker has no send action there.
        if (runtime?.draft && document.querySelector("main")?.dataset.thread==="true") {
          allow.hidden = true;
        }
        area.append(allow);
      } else {
        const controls = node("section");
        controls.dataset.preparationControls = site;
        controls.dataset.inChat = "";
        controls.append(node("h3",names[site]+" report preparation"),
          node("p","Rechecking may use your AI provider and issue fresh temporary numbers. Charges may apply. Withdrawing preparation keeps your investigation and any submitted reports."),
          button("Withdraw " + names[site] + " preparation", () => { withdraw(site); draw(running); }));
        const again = button(checking.has(site) ? "Checking…" : "Recheck " + names[site], () => void prepare(site, true));
        again.disabled = checking.has(site) || busy;
        controls.append(again);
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
        controls.append(exceptions);
        area.append(controls);
      }
    }
    const counts: Record<string, number> = {};
    for (const card of cards) {
      const status = card.outcome==="UNAVAILABLE" && card.allowed && !card.checking ? "guidance" : draftCard(card).status;
      counts[status] = (counts[status] ?? 0) + 1;
    }
    area.append(node("p", "Ready: " + (counts.ready ?? 0) + " · Waiting: " + (counts.waiting ?? 0) +
      " · On hold: " + (counts.held ?? 0) + " · Guidance: " + (counts.guidance ?? 0) +
      " · Excluded: " + (counts.excluded ?? 0) + " · Checking: " + (counts.checking ?? 0)));
    // Only already verified, permitted and still unanswered post versions
    // can enter this queue. Grouping a question never groups its statement.
    const candidates: ReviewItem[] = [];
    const otherSite: ReviewItem[] = [];
    const open = new Set(coverage.filter(row=>row.state==="QUESTION").map(row=>row.ref));
    const sources = new Map(posts.map(item => [item.ref, desk.formSource(item.ref)]));
    for (const item of posts) {
      const source = sources.get(item.ref);
      if (!open.has(item.ref) || !source?.canDescribe || !book.allowed(item.site) || source.target !== item.target ||
          source.row.version !== item.version || item.reasonCode !== "INSUFFICIENT_EVIDENCE") continue;
      const group = focus && item.site!==focus ? otherSite : candidates;
      group.push({ followUp:followUp.has(item.ref), ref: item.ref, target:item.target, version: item.version, post: source.post,
        revision:JSON.stringify([source.revision,source.correctionRevision,book.reviewRevision(item.ref),item.answerVersion]),
        matchedCopy: source.matchedCopy });
    }
    const task = review.next(candidates, () => draw(running), !!advisor, otherSite);
    offered = task.proposal;
    correcting=!!task.correcting;
    if (task.proposal) {
      const rows=evidenceRows(snapshot,followUp);
      rendered=JSON.stringify(rows);
      const pending=new Set(candidates.filter(item=>!review.deferred(item.ref,item.version)).map(item=>item.ref));
      decisionFor=reviewDecision(rows,pending,task.proposal.facts,()=>{
        const request=runtime?.reviewRequest?.();
        return [request,request?.only,request?.first];
      });
      if (onReview && !running && !checking.size) queueMicrotask(onReview);
    }
    if (task.reopen) {
      const reopen = button("Review held posts", task.reopen);
      reopen.dataset.reopenPosts = "";
      reopen.dataset.mirrored = "";
      reopen.disabled = busy || !!checking.size;
      area.append(reopen);
    }
    const deferred = node("details");
    const sorted = [...posts].sort((a, b) => Number(b.outcome === "READY") - Number(a.outcome === "READY"));
    for (const item of sorted) {
      const { site, ref, target, version } = item;
      if (!book.allowed(site) || reports.occupied(target)) continue;
      const box = node("article");
      box.dataset.target = target;
      box.dataset.site = site;
      box.dataset.outcome = item.outcome;
      if (item.reasonCode==="DRAFT_MODEL_HELD") {
        const retry=button("Retry this draft",()=>{
          if (!retry.isConnected || checking.has(site) || !book.allowed(site) || closed || running) return;
          void prepare(site,true,false,{ref,target,version,held:true});
        });
        retry.disabled=busy || checking.has(site);
        const reason=item.draftFailure==="hold" ? "The AI left this post on hold." :
          item.draftFailure==="wording" ? "The form matched, but the suggested wording could not be used. Retry this draft without re-entering your facts." :
          item.draftFailure==="response" ? "The draft response did not match the verified form or evidence." :
          "The draft request could not be completed.";
        box.append(node("p",reason),retry);
      }
      const proposed=review.disposition(ref,version);
      if (proposed) box.dataset.reviewDecision=proposed;
      const source = sources.get(ref);
      if (!source || source.row.version !== version || source.target !== target) continue;
      const who = source.post.alias ? " · @" + source.post.alias : "";
      box.append(node("strong", names[site] + " · " + target + " · v" + version + who));
      const scope=snapshot.scopes?.find(row=>row.ref===ref && row.version===version);
      if (scope?.exception) box.append(node("p",({
        OWN:"Your account. Excluded.", ALLOWED:"Authorized account. Excluded.",
        POST:"This post is an individual exception. Excluded.", ACCOUNT:"Account exception. Excluded.",
        TAKEOVER:"Possible account takeover. Impersonation is on hold. Other harms are assessed separately.",
      })[scope.exception]));
      const group = materialGroups.find(link=>link.members.some(member=>member.ref===ref && member.version===version));
      if (group) box.append(node("p", (group.basis==="DECLARED" ? "Same material in your statement" : "Verified same content") +
        " · " + group.members.length + " posts · Publication permission " +
        ({DENIED:"denied",ALLOWED:"granted",UNCONFIRMED:"unconfirmed"})[group.permission] + "."));
      if (!group && scope?.basis && item.outcome!=="EXCLUDED") box.append(node("p",
        (scope.basis==="DECLARED"?"Material in your statement":"Verified same content")+
        (scope.individual?" · This post only":"")+" · Publication permission "+
        ({DENIED:"denied",ALLOWED:"granted",UNCONFIRMED:"unconfirmed"})[scope.permission]+"."));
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
      if (proposed) box.append(node("p", ({
        ASK: task.selected?.ref===ref ? "Your model recommends asking about this post now." : "Your model recommends a separate question for this post.",
        GOAL: "Your model held this post because it may be outside your review criteria.",
        CONTEXT: "Your model left this open because there is too little public context.",
        FACT: "This post remains open for review. A personal detail may need confirmation.",
      })[proposed]));
      if (task.open && candidates.some(c=>c.ref===ref && !review.deferred(c.ref,c.version)))
        box.append(button("Answer privately for this post",()=>task.open?.(ref)));
      if (task.selected?.ref === ref) {
        box.append(describeMatch(site, ref, target, version, task));
      } else box.append(node("p", explain[item.reasonCode] ?? "Preparation paused."));
      if (item.outcome === "UNAVAILABLE") {
        const link = node("a", "How to report directly on " + names[site]);
        link.href = siteOrigin(site) + "/#report/" + target + "/" + version;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        box.append(node("p", "No report was submitted automatically."), link);
      }
      if (item.reasons.length > 1 || item.reasons.some(type => type !== item.reason)) {
        const selected = item.draft?.category ?? item.reason;
        const proposed = !item.draft && !item.prioritized && !!runtime?.draft;
        const choices=item.reasons.map(type=>item.options?.[type] ?
          type+" → form "+item.options[type]+", category "+type : type+" → no supported form");
        box.append(node("p",choices.join(" · ")+". "+
          (item.draft ? "This draft uses "+item.draft.category+". " :
            selected && item.options?.[selected] ? (proposed ? "The proposed category is " : "The selected category is ")+selected+". " : "")+
          "Only one reason is sent for this post. Switching replaces the draft and requires separate approval."));
        for (const type of item.reasons) {
          if (item.options?.[type] && (type !== selected || proposed)) {
            box.append(button("Use " + type, () => { if (book.choose(ref, type)) void prepare(site); }));
          }
        }
      }
      const { draft, expiresAt, answerVersion } = item;
      let approval: HTMLButtonElement | undefined;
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
        send.disabled = busy || !ledger.allows(site) || checking.has(site) || approving.has(ref) || !reports.remaining() || Date.now() >= expiresAt;
        const view = reportReview(item,draft,expiresAt);
        box.prepend(view.head);
        box.append(view.columns);
        approval = send;
      } else if (draft) {
        box.append(node("p", "Form " + draft.formId + " · " + draft.category + " · Request " + draft.requestId + ". Sending is unavailable."));
      } else if (stopped.has(ref)) box.append(node("p", "Not sent. Recheck the site and approve a fresh draft."));
      const edits = item.editable.filter(name => !item.questions.includes(name));
      if (edits.length) {
        const details = node("details");
        details.append(node("summary", "Correct or clear details"));
        for (const field of edits) details.append(button("Clear " + labels[field], () => {
          if (!book.allowed(site)) return;
          // Retraction invalidates the approval and any in-flight wording
          // immediately, even while a different post is being prepared.
          book.edit(ref, field, null, field!=="change");
          if (field==="change") review.correct(ref,version);
          if (running || checking.has(site)) draw(running);
          else void prepare(site,false,false,field==="change" ? {ref,target,version} : undefined);
        }));
        box.append(details);
      }
      if (approval) box.append(node("p","Demo only. This sends one report to the fictional site. No real report is filed."),approval);
      if (item.outcome==="UNAVAILABLE" || item.reasonCode==="CHOOSE_REASON" || item.reasonCode==="DRAFT_MODEL_HELD") box.dataset.inChat="";
      // Preserve every result. Keep actionable rows, questions and
      // receipts ahead of a long list of non-actionable review outcomes.
      if ((list.length > 5 || source.canDescribe) && ["HELD", "EXCLUDED"].includes(item.outcome) &&
          !item.questions.length && !box.querySelector("button, input, textarea")) deferred.append(box);
      else area.append(box);
    }
    if (deferred.childElementCount) {
      deferred.dataset.inChat="";
      deferred.prepend(node("summary", "On hold or excluded (" + deferred.childElementCount + ")"));
      area.append(deferred);
    }
    if (busy || checking.size || !questions.length) return;
    const form = node("form");
    form.autocomplete = "off";
    const save: (() => void)[] = [];
    for (const { field, targets, refs } of questions) {
      const operator = field === "operator" && sources.get(refs[0])?.post.alias;
      const editedPost = field === "consent" && refs.every(ref =>
        list.find(row => row.ref === ref)?.reasons.includes("SYNTHETIC"));
      const prompt = editedPost ? "Did you allow this edited version to be published?" : prompts[field];
      const label = node("label", targets.join(", ") + (operator ? " · @" + operator : "") + " — " + prompt);
      const control = answerControl(field, editedPost);
      control.dataset.scope = JSON.stringify(refs.map(ref => [ref, sources.get(ref)?.row.version]));
      if (list.some(i => refs.includes(i.ref) && i.reasonCode === "INVALID_FIELDS")) control.setAttribute("aria-invalid", "true");
      label.append(control);
      form.append(label);
      const attested = field === "change" && control instanceof HTMLInputElement ? changeField(control, form) : undefined;
      save.push(() => {
        const value = field === "change" ? attested?.() : control.value.trim();
        if (field === "consent" && value === "originalOnly") {
          // Retain both scopes until each current F1 is bound.
          if (editedPost) for (const ref of refs) book.edit(ref, field, "ORIGINAL_ONLY", false);
        } else if (value) {
          const binary = field === "operator" || field === "consent" || field === "private";
          if (!binary || value === "yes" || value === "no") book.edit(refs[0], field, binary ? value === "yes" : value);
        }
        control.value = "";
      });
    }
    form.append(node("button", "Check my answers"));
    form.addEventListener("submit", event => {
      event.preventDefault();
      if (closed || !form.isConnected || running || checking.size) return;
      save.forEach(apply => apply());
      for (const site of new Set(list.filter(item=>!focus || item.site===focus).map(item => item.site))) void prepare(site);
    });
    area.append(form);
  }

  function grouping(refocus=false) {
    if (running || closed || checking.size || (correcting && !refocus)) return;
    const site=reviewSite;
    if (area.dataset.focusSite!==site || (!site && document.querySelector("main")?.dataset.thread==="true")) return;
    const field = area.querySelector<HTMLTextAreaElement>('textarea[name="postChange"]');
    const proposal = offered;
    if (!proposal || field?.value) return;
    const task = field && postQuestions.get(field);
    const key = rendered;
    const readDecision=decisionFor;
    const decision = readDecision();
    const coverage=visibleReview().coverage.filter(row=>book.allowed(row.site) && (!site || row.site===site));
    const preparation=Array.from(new Set(coverage.map(row=>row.site)),source=>{
      let life=reviews.get(source);
      if (!life) reviews.set(source,life=new AbortController());
      return life.signal;
    });
    const unchanged=()=>!closed && !running && !checking.size && preparation.every(grant=>!grant.aborted) &&
      decision===readDecision() && evidence(visibleReview(),outstanding().follow)===key &&
      !field?.value && !element<HTMLTextAreaElement>("#chat-message").value;
    const live = () => area.dataset.focusSite===site && key===rendered && offered===proposal &&
      (!field || !!task?.current()) && unchanged();
    const away = () => !!site && !!reviewSite && area.dataset.focusSite===reviewSite && reviewSite!==site && unchanged();
    return {key,decision,site,preparation,facts:proposal.facts,coverage,live,away,
      apply:(...args:Parameters<typeof proposal.apply>)=>live() ? proposal.apply(...args) :
        away() && !!proposal.finishAway?.(...args)};
  }

  return { draw, preparationChoice, prepareAllowed, grouping, pending: () => checking.size ? Promise.all(checking.values()) : undefined,
    awaitingApproval: () => !!pendingApproval(area, area.dataset.focusSite),
    occupied: reports.occupied, stop: withdraw, reset() {
    relationJob?.abort();
    for(const reviewLife of reviews.values()) reviewLife.abort();
    reviews.clear();
    review.reset();
    checking.clear();
    choices.clear();
    stopped.clear();
    supplements.clear();
    statuses.stop();
    book.withdraw("SOCIAL");
    book.withdraw("VIDEO");
  }, close() {
    area.removeEventListener?.("review-focus",refocusReview);
    closed = true;
    relationJob?.abort();
    for(const reviewLife of reviews.values()) reviewLife.abort();
    reviews.clear();
    review.reset();
    checking.clear();
    choices.clear();
    supplements.clear();
    statuses.close();
    book.close();
    area.replaceChildren();
    area.hidden = true;
  } };
}
