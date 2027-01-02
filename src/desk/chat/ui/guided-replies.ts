import { modelHints } from "./error-panel.ts";
import { deviceEditor } from "./device-editor.ts";
import { resultStep } from "../review-turn.ts";
import { proposedAnswer } from "./typed-answer.ts";
import { exclusion, withdrawal } from "./lookup-command.ts";
import { retries, outgoing } from "./public-range.ts";
import { knownChoices, readPlan, planControls, type ScopeSource, type StepContext } from "../conversation-plan.ts";
import type { ChatSession } from "../types.ts";
import type { DeskNetwork } from "../../executor/desk-network.ts";
import { showConversationResults, updateConversationMeter, currentSummary, resultHeadline, showBreakdown } from "./conversation-results.ts";
import { procedureFor, nextQuestion, intakeQuestions, type IntakeQuestion } from "../procedure.ts";
import { type Search, siteLabels, methodLabels, scopes, compoundEdit, type Edit, type Turn } from "../turn.ts";
import { caseFacts } from "./case-facts.ts";
import { accountReplies } from "./account-replies.ts";
import { linksIn } from "./intake-answers.ts";
import { element } from "./panel.ts";
import { investigationTurns, type Option, type Prompt } from "./scoped-reply.ts";

const planners = new WeakMap<HTMLFormElement, {session: ChatSession; network: DeskNetwork}>();
export function connectPlanner(form: HTMLFormElement, session: ChatSession, network: DeskNetwork) {
  planners.set(form, {session, network});
}

const questions = {
  subject: "Are you 18 or older and reporting for yourself?",
  region: "Do you currently live in the United States?",
  intimate: "Does this involve private intimate material?",
};
type Task = Prompt & { identityStep?:StepContext["identityStep"]; available?:StepContext["available"]; edits?: Partial<Record<Edit, (confirmReview?:()=>boolean) => void | boolean>> };
const fields = Object.keys(questions) as (keyof typeof questions)[];


export function scopeEdits(sites: readonly Pick<HTMLInputElement,"name"|"disabled">[],
  select: (site:string, method:string) => void | boolean) {
  const edits: NonNullable<Task["edits"]> = {};
  const available = (id:string) => sites.some(box => box.name === id && !box.disabled);
  for (const {code,site,method} of scopes) {
    const name = site === "Weave" ? "SOCIAL" : site === "Frame" ? "VIDEO" : "both";
    const ready = () => name === "both" ? available("SOCIAL") && available("VIDEO") : available(name);
    if (ready()) edits[code] = () => { if (!ready()) return false; return select(name, method); };
  }
  return edits;
}

export type GuidedTurn = Turn & { waiting?(active: boolean): void };

export function guidedReplies(directQuestions: () => boolean) {
  const questionsForAI = new WeakMap<Event, GuidedTurn>();
  const main = element("main");
  const intake = element<HTMLFormElement>("#intake");
  const local = element("#local-reply");
  const form = element<HTMLFormElement>("#chat-form");
  const input = element<HTMLTextAreaElement>("#chat-message");
  const send = element<HTMLButtonElement>('[data-agent-check="send"]');
  const notice = element("#local-warning");
  const choices = element("#local-choices");
  const question = element("#local-question");
  const edit = element<HTMLButtonElement>("#show-answers");
  const attach = element<HTMLButtonElement>("#attach");
  const log = element('[role="log"]');
  const investigation = investigationTurns({ guided: true });
  const results = showConversationResults(local);
  const byline = local.querySelector<HTMLElement>(".eyebrow");
  let accountOptions = false;
  let planRequest: AbortController | undefined;
  let missingQuestion = false;
  let offered: Set<string> | undefined;
  let displayed = "";
  let planKey = "";
  let lastPlan: { fallback?:boolean; key:string; reply:string; actions:string[]; question:string } | undefined;
  // Leaving the results to review permission is not a request to pay again.
  // The key includes the device's result revision, scope and current choices.
  let summaryAttempt: { key:string; plan?:NonNullable<typeof lastPlan>; failure?:string } | undefined;
  function invalidate() {
    planRequest?.abort();
    planRequest = undefined;
    planKey = "";
    offered = undefined;
    lastPlan = undefined;
  }
  const accounts = accountReplies();
  const facts = caseFacts(() => linksIn(element<HTMLTextAreaElement>('[name="addresses"]').value).length > 0);
  let revision = 0;
  let occurrence = 0;
  let progressTurn: { revision:number; check: NonNullable<Task["progressCheck"]> } | undefined;
  let previousOwner: Element | undefined;
  let draftOffer: HTMLButtonElement | undefined;
  let confirming: number | undefined;
  let deferPlanning = false;
  function clearProposal() {
    if (confirming !== undefined) showPendingQuestion(confirming,false);
    draftOffer = undefined;
    confirming = undefined;
    notice.replaceChildren();
    choices.hidden = false;
    question.hidden = false;
  }
  function isCurrent(task: Task, generation: number) {
    if (generation !== occurrence || !active || main.dataset.thread !== "true") return false;
    const live = current();
    return live?.id === task.id && live.owner === task.owner && (!task.owner || task.owner.isConnected);
  }
  // Keep only a local pointer. A question to the provider is not a new answer.
  let lastAnswer: typeof fields[number] | undefined;
  let active: Task | undefined;
  const device = deviceEditor(intake, current, (key, recordEdit) => {
    selectedQuestion = undefined;
    revision++;
    clearProposal();
    refresh();
    if (key === "identity") {
      recordEdit?.();
      const note = document.createElement("p");
      note.className = "visitor";
      note.textContent = "Confirmed · Name for on-device profile comparison";
      log.insertBefore(note, history?.entry.parentElement === log ? history.entry : null);
    }
  }, () => {
    const session = planners.get(form)?.session;
    return !send.disabled && !!session?.view().model?.ready && !session.pendingChange() && main.dataset.home !== "true";
  });
  let siteSelected = false;
  let methodSelected = false;
  let plan: IntakeQuestion[] | undefined;
  let initialPrompt: {prompt:unknown; scope:string} | undefined;
  // Track provenance independently of question progress and permissions.
  const defaults: ScopeSource = {sites:"default",method:"default"};
  let scopeSource = defaults;
  let lastStage: {task:string; source:string} | undefined;
  function scopeKey() {
    const {selected,face,copy} = scopeControls();
    return JSON.stringify([selected.map(site=>site.name),face.checked,copy.checked,scopeSource]);
  }
  function setSource(axis:keyof ScopeSource, value:ScopeSource["sites"]) {
    scopeSource = {...scopeSource,[axis]:value};
  }
  const unsure = "I’m not sure yet.";
  let deferredIssue = false;
  // A choice for this turn (including a correction) does not revise the
  // original intake plan or decide which other facts are needed.
  let selectedQuestion: IntakeQuestion | undefined;
  let correctingIntimate = false;
  let version = "";
  function reset() {
    revision++;
    clearProposal();
    occurrence++;
    previousOwner = undefined;
    scopeSource = defaults;
    lastStage = undefined;
    deferPlanning = false;
    facts.reset();
    summaryAttempt = undefined;
    invalidate();
    results.reset();
    accountOptions = false;
    lastAnswer = undefined;
    plan = undefined;
    deferredIssue = false;
    initialPrompt = undefined;
    correctingIntimate = false;
    selectedQuestion = undefined;
    device.close(false);
    siteSelected = methodSelected = false;
    version = notice.textContent = "";
    active = undefined;
    history?.entry.remove();
    history = undefined;
  }
  intake.addEventListener("reset", reset);
  intake.addEventListener("details-returned", event=>{
    const names: string[]=(event as CustomEvent).detail?.fields ?? [];
    if(names.some(n=>n==="SOCIAL" || n==="VIDEO")) { siteSelected=true; setSource("sites","user"); }
    if(names.some(n=>n==="face" || n==="copy")) { methodSelected=true; setSource("method","user"); }
    if(names.length){selectedQuestion=undefined;revision++;version="";invalidate();}
  });
  function reconsiderScope() {
    revision++;
    scopeSource = defaults;
    siteSelected = methodSelected = false;
  }
  intake.addEventListener("capture-scope", () => { revision++; siteSelected = false; });
  intake.addEventListener("sites-cleared", () => {
    siteSelected = false;
    setSource("sites","default");
  });
  intake.addEventListener("click", event => {
    const field = event.target;
    if (changingScope || !(field instanceof HTMLInputElement) || field.disabled) return;
    const axis = ["SOCIAL","VIDEO"].includes(field.name) ? "sites" :
      ["face","copy"].includes(field.name) ? "method" : undefined;
    if (axis) setSource(axis,event.isTrusted ? "user" : "unknown");
  });
  // Correcting eligibility retires the connected investigation, including
  // its site and comparison choices. Keep other answers and the ledger.
  intake.addEventListener("eligibility-reopened", reconsiderScope);
  element("#edit-intake").addEventListener("click", () => { siteSelected = methodSelected = false; });
  let changingScope = false;
  let confirmingAnswer = false;
  function scopeControls(source: "user" | "proposed" = "user") {
    const sites = Array.from(intake.querySelectorAll<HTMLInputElement>("#lookup-options input:not([name^=explore])"));
    const selected = sites.filter(site => site.checked);
    const hasLink = sites.some(site => site.value === "TARGETS");
    const face = element<HTMLInputElement>('[name="face"]');
    const copy = element<HTMLInputElement>('[name="copy"]');
    const setMethod = (mode: string) => {
      if (face.checked !== (mode === "face" || mode === "both")) face.click();
      if (copy.checked !== (mode === "copy" || mode === "both")) copy.click();
      methodSelected = true;
      setSource("method",source);
    };
    // A combined scope change is one edit. Never plan against half of it.
    const update = (apply:()=>void) => {
      if (changingScope || intake.hidden || !sites.length || sites.some(s=>s.disabled || !s.isConnected)) return false;
      changingScope=true;
      try { apply(); } finally { changingScope=false; }
    };
    const selectMethod = (mode:string) => face.disabled || copy.disabled ? false : update(()=>setMethod(mode));
    const selectSites = (which: string, method?: string) => {
      if ((method || which === "none") && (face.disabled || copy.disabled)) return false;
      if (which !== "none" && (which === "both" ? sites.length !== 2 : !sites.some(site=>site.name===which))) return false;
      return update(()=>{
        for (const site of sites) {
          if (site.checked !== (which === site.name || which === "both")) site.click();
        }
        siteSelected = true;
        setSource("sites",source);
        if (which === "none") { setMethod("none"); methodSelected = false; setSource("method","default"); }
        else if (method) setMethod(method);
      });
    };
    return { sites, selected, hasLink, face, copy, selectMethod, selectSites };
  }
  function answerForIntake(candidate?:IntakeQuestion): Task | undefined {
    const suggested = element("#suggested");
    if (suggested.hidden) return;
    if (!element("#clarify-type").hidden) {
      const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>("#clarify-type button"));
      return {id:"clarify", text:element("#type-question").textContent!,
        choices:buttons.map(b => [b.textContent!, () => b.click()]),
        edits:{"clarify:add":()=>element("#type-add").click(),"clarify:replace":()=>element("#type-replace").click(),
          "clarify:dismiss":()=>element("#type-dismiss").click()}};
    }
    const { sites, selected, hasLink, face, copy, selectMethod, selectSites } = scopeControls();
    const unanswered = (key:typeof fields[number]) => !element<HTMLSelectElement>('#intake [name="'+key+'"]').value;
    const eligible = element<HTMLSelectElement>('#intake [name="subject"]').value === "SELF_ADULT" &&
      element<HTMLSelectElement>('#intake [name="region"]').value === "US";
    const discovery = face.checked && !copy.checked && !hasLink && !intake.querySelector('[name="reason"]:checked');
    const privateNeeded = correctingIntimate || (!discovery && (!plan?.length || plan.includes("intimate") || !!intake.querySelector('[value="NCII"]:checked')));
    const missing = facts.current(!privateNeeded);
    const pending = {
      issue: !discovery && !(deferredIssue && (!siteSelected || (selected.length && !methodSelected))) && !intake.querySelector('[name="reason"]:checked'),
      subject: unanswered("subject"), region: unanswered("region"),
      intimate: privateNeeded && unanswered("intimate"), identity: !!missing,
      sites: !siteSelected, method: siteSelected && !!selected.length && !methodSelected,
    };
    // A pending exact-name confirmation is local and must keep its original target.
    if (missing?.id==="identity" && !missing.notice) return missing;
    const next=candidate ?? (selectedQuestion && pending[selectedQuestion] ? selectedQuestion : nextQuestion(plan ?? [],pending));
    if (!next && Object.values(pending).some(Boolean)) {
      const available:NonNullable<StepContext["available"]>={};
      for (const id of intakeQuestions) {
        if (!pending[id]) continue;
        const task=answerForIntake(id);
        available[id]=knownChoices((task?.choices??[]).map(([name])=>name));
      }
      return {id:"intakePlan",text:"Choose Retry to ask your AI for the next question, or come back later.",available,
        identityStep:missing?.id==="unauthorized" || missing?.id==="captureOther" ? missing.id : undefined};
    }
    if (next === "issue") {
      const options = Array.from(intake.querySelectorAll<HTMLInputElement>('[name="reason"]'));
      const alternatives: Option[] = options.map(o => [o.closest("label")!.textContent!.trim(), () => o.click()]);
      // A local deferral is neither a harm classification nor a search choice.
      if (!siteSelected || (selected.length && !methodSelected))
        alternatives.push([unsure, () => { deferredIssue = true; }]);
      return {id:"issue", text:"Which issue fits this post? You can correct it later.",
        choices:alternatives,
      };
    }
    for (const key of fields) {
      const control = element<HTMLSelectElement>('#intake [name="' + key + '"]');
      if (next !== key) continue;
      const set = (value: string) => {
        control.value = value;
        control.dispatchEvent(new Event("change", {bubbles:true}));
      };
      return {id:key, text:questions[key],
        choices:Array.from(control.options).filter(o => o.value).map(o => [o.text, () => set(o.value)])};
    }
    if (next === "identity") return missing;
    const extras: Option[] = !eligible ? [] : [
      ["Enter account name", () => element<HTMLButtonElement>("#enter-account").click()],
      ["Manage accounts", () => accounts.add.click()],
      ["Add screenshot", () => accounts.file.click()],
    ];
    const edits: Task["edits"] = eligible ? {accounts:()=>accounts.add.click()} : {};
    if (next === "sites") {
      return {id:"sites",
        text:(hasLink ? "I can check the linked posts without a photo." : "I can check public posts. Photo comparisons run on this device.") +
        " Where should I look? " + sites.map(s => s.closest("label")!.textContent!.trim()).join(". ") +
        ". Nothing opens yet. For protection alone, skip public search." +
        (eligible ? " You can add an account under Account options before connecting." : " Eligibility is checked before connecting."),
        choices:Object.entries(siteLabels).map(([site,label]) =>
          [label,()=>selectSites(site==="Weave" ? "SOCIAL" : site==="Frame" ? "VIDEO" : site)]),
        edits};
    }
    if (next === "method") {
      const options: Option[] = Object.entries(methodLabels).map(([method,label]) => [label,()=>selectMethod(method)]);
      if (hasLink) options.unshift(options.pop()!);
      return {id:"method", text:(hasLink ? "A post link or confirmed account is enough for a targeted check. " : "If you have no link, two different face photos or one shared copy can help. ") +
        "Would you like a local comparison? Your files stay on this device. You’ll attach them after connecting.",
        choices:options, edits};
    }
    const review = () => intake.dispatchEvent(new Event("review-investigation"));
    const change = () => { siteSelected=false; accountOptions=false; };
    if (accountOptions) return {id:"accounts", text:"Add a clue or exclude an account from the results.", file:accounts.file,
      choices:[...extras.map(([label,run]) => [label,()=>{accountOptions=false;return run();}] as Option),
        ["Back to investigation",()=>{accountOptions=false;}]]};
    const expand = Array.from(intake.querySelectorAll<HTMLInputElement>('[name^="explore-"]:enabled'));
    const more: Option[] = expand.map(box=>[(box.checked ? "Only linked posts on " : "Also search public posts on ") +
      (box.name.endsWith("SOCIAL") ? "Weave" : "Frame"),()=>box.click()]);
    edits.review = review;
    edits["sites:review"] = change;
    for (const key of ["Weave","Frame","both"] as const) {
      const boxes = expand.filter(box => key === "both" || box.name === "explore-"+(key === "Weave"?"SOCIAL":"VIDEO"));
      if (!boxes.length) continue;
      for (const mode of ["explore","linked"] as const) edits[mode+":"+key as Edit] = () => {
        for (const box of boxes) if (box.checked !== (mode === "explore")) box.click();
      };
    }
    const sitesText = selected.map(s=>s.name === "SOCIAL" ? "Weave" : "Frame").join(" and ");
    return {id:"scope", text:sitesText
      ? "Review the plan for " + sitesText + ". You can change it before connecting."
      : "No public search is selected. You can still choose protection.",
      choices:[["Review investigation",review],["Change sites",change], ...more,
        ...(eligible ? [["Account options",()=>{accountOptions=true;}] as Option] : [])],
      edits};
  }
  // Describe exactly the controls the shared investigation form will submit.
  function describePlan({selected,face,copy}:ReturnType<typeof scopeControls>) {
    if (!selected.length) return "No public search selected. No site has been authorized.";
    const rows = selected.map(box => {
      const site = box.name === "SOCIAL" ? "Weave" : "Frame";
      const more = intake.querySelector<HTMLInputElement>('[name="explore-'+box.name+'"]:enabled');
      const source = box.value === "LIST" ? "Public posts" :
        more?.checked ? "Linked posts or accounts and public posts" : "Linked posts or confirmed accounts only";
      const modes = [face.checked && "face",copy.checked && "copy"].filter(Boolean).join(" and ");
      const images = modes ? "Images for "+modes+" comparison on this device" : "No image comparison";
      const exceptions = Array.from(element("#excluded-list").children)
        .filter((row): row is HTMLElement => row instanceof HTMLElement && row.dataset.site === box.name);
      const held = exceptions.filter(row => row.dataset.relationship === "takeover").length;
      const excluded = exceptions.length - held;
      const summary = exceptions.length ? [excluded && excluded+" excluded from reports",held && held+" on hold for impersonation only"].filter(Boolean).join(", ") : "none";
      return site+" · "+source+"\n"+images+". Account exceptions: "+summary+".";
    });
    const suggested = [scopeSource.sites==="proposed" && "sites",scopeSource.method==="proposed" && "comparison method"].filter(Boolean);
    return (suggested.length ? "AI suggestion · "+suggested.join(" and ")+". You can change this plan.\n\n" : "")+
      rows.join("\n\n")+"\n\nReview only. Connect each site separately to allow access.";
  }

  function current(): Task | undefined {
    const task = accounts.current() ?? (intake.hidden ? investigation() : answerForIntake());
    if (task?.id === "matches") {
      const edits: NonNullable<Task["edits"]> = {};
      for (const [code,site] of [["Weave","SOCIAL"],["Frame","VIDEO"]] as const) {
        if (investigation.canRequest(site)) {
          edits[("draft:"+code) as Edit] = () => investigation.request(site);
          for(const type of ["SYNTHETIC","NCII"] as const)
            edits[("draft:"+code+":"+type) as Edit] = () => investigation.request(site,type);
        }
      }
      return {...task,edits};
    }
    return task;
  }
  function correct(key: typeof fields[number]) {
    if (!facts.correct(key)) {
      notice.textContent = "This answer could not be reopened. Check the case status and any existing request numbers.";
      return;
    }
    if (key==="intimate") correctingIntimate=true;
    selectedQuestion = key;
    finish();
  }
  function requestCorrection(key:typeof fields[number],task:Task) {
    if (!intake.hidden) return correct(key);
    const confirm=document.createElement("button");
    const cancel=document.createElement("button");
    const turn=revision;
    confirm.type=cancel.type="button";
    confirm.textContent="Stop investigation and correct my answer";
    cancel.textContent="Cancel";
    cancel.onclick=()=>{ if (cancel.isConnected) notice.replaceChildren(); };
    confirm.onclick=()=>{
      if (!confirm.isConnected || active?.id!==task.id || turn!==revision || !intake.hidden) return;
      notice.replaceChildren();
      correct(key);
    };
    notice.replaceChildren("Changing eligibility stops this investigation, ends current permissions and cancels unused approvals. Existing receipts are kept. Sent requests cannot be changed. ",confirm," ",cancel);
  }
  function intakeEdits(task:Task): NonNullable<Task["edits"]> {
    if (intake.hidden || element("#suggested").hidden || ["clarify","capture","accounts"].includes(task.id)) return {};
    const {sites,selected,selectSites,selectMethod} = scopeControls("proposed");
    if (!sites.length || sites.some(site=>site.disabled)) return {};
    const edits: NonNullable<Task["edits"]> = {
      ...scopeEdits(sites,selectSites),
      "sites:Weave":()=>selectSites("SOCIAL"), "sites:Frame":()=>selectSites("VIDEO"),
      "sites:both":()=>selectSites("both"), "sites:none":()=>selectSites("none"),
    };
    if (selected.length || !siteSelected) for (const kind of ["face","copy","both","none"] as const)
      edits[`method:${kind}`] = ()=>selectMethod(kind);
    return edits;
  }
  function editsFor(task: Task) {
    const edits: NonNullable<Task["edits"]> = {...task.edits, ...intakeEdits(task)};
    if (task.id !== "accounts" && task.id !== "capture") {
      const previous = lastAnswer;
      edits["edit:last"] = () => {
        if (!previous || previous !== lastAnswer) {
          notice.textContent = "Which answer do you want to correct? No answer changed.";
          return false;
        }
        requestCorrection(previous,task);
      };
      for (const key of fields) edits["edit:"+key as Edit] = () => {
        requestCorrection(key,task);
      };
    }
    if (intake.hidden && task.id !== "accounts" && task.id !== "capture") {
      const access = element("#site-access");
      // Both public names are always available for a request. Only the
      // device knows which grants exist. A proposal cannot change one.
      for (const source of ["Weave","Frame"] as const) {
        const remove=exclusion(access,source), add=exclusion(access,source,true);
        if (remove) edits[`exclude:${source}`]=remove;
        if (add) edits[`include:${source}`]=add;
        const offered = withdrawal(access,source)?.signal;
        edits[`withdraw:${source}`] = () => {
          if (!offered || offered.aborted || offered !== withdrawal(access,source)?.signal) {
            notice.textContent = "No current permission to withdraw for " + source + ".";
            return false;
          }
          const confirm = document.createElement("button");
          const cancel = document.createElement("button");
          confirm.type = cancel.type = "button";
          confirm.textContent = "Withdraw permission for " + source;
          cancel.textContent = "Cancel";
          cancel.onclick = () => { if (cancel.isConnected) notice.replaceChildren(); };
          confirm.onclick = () => {
            if (!confirm.isConnected) return;
            notice.replaceChildren();
            const current = withdrawal(access,source);
            if (offered.aborted || current?.signal !== offered || !intake.hidden) {
              notice.textContent = "This permission changed. Review the current site access.";
              return;
            }
            current.button.click();
          };
          notice.replaceChildren("Stop checks and remove results for " + source + " only? ",confirm," ",cancel);
        };
      }
    }
    if (!intake.hidden && task.id !== "clarify") {
      const field = (type:string) => element<HTMLInputElement>('[name="reason"][value="'+type+'"]');
      for (const type of ["SYNTHETIC","IMPERSONATION","NCII"]) {
        edits["add:"+type as Edit] = () => { if (!field(type).checked) field(type).click(); };
        for (const old of ["SYNTHETIC","IMPERSONATION","NCII"]) if (type !== old) {
          edits["replace:"+old+":"+type as Edit] = () => {
            if (!field(old).checked) return false;
            if (!field(type).checked) field(type).click();
            field(old).click();
          };
        }
      }
    }
    if (procedureFor(task.id) === "change") {
      edits.refocus = confirmReview => {
        if (!confirmReview) return false;
        const turn = revision;
        const confirm = document.createElement("button");
        confirm.type = "button";
        confirm.textContent = "Use my request for this review";
        confirm.onclick = () => {
          if (!confirm.isConnected || revision!==turn || current()?.id!==task.id) return;
          if (!task.proposal?.refocus?.(confirmReview)) {
            notice.textContent = "That group has changed. Check the current post.";
            return;
          }
          revision++;
          finish();
        };
        notice.replaceChildren(confirm);
      };
    }
    // Resuming and ending require a fresh visitor action even after a proposal.
    for (const [name,run,key] of task.choices ?? []) {
      if (key) edits[key] = () => {
        if (key === "resume" || key === "end" || key==="hold" || key.startsWith("restartList:")) {
          notice.textContent = "Confirm with “"+name+"” to change the investigation.";
          return;
        }
        if (run() === false) {
          notice.textContent = "This action is no longer available. Check the current investigation status.";
          return false;
        }
      };
    }
    return edits;
  }
  type History = { entry: HTMLElement; group: HTMLElement; labels: Map<number, HTMLElement>; generation: number; resultRevision?: string | number };
  let history: History | undefined;
  // Reserve the question’s original position even when another turn intervenes.
  // History contains only text. Never clone live controls, data or callbacks.
  function remember(generation: number) {
    const buttons = Array.from(choices.querySelectorAll<HTMLButtonElement>("button[data-action]"));
    if (!buttons.length) return;
    const entry = document.createElement("section");
    entry.className = "local-history";
    entry.hidden = true;
    const title = document.createElement("p");
    title.textContent = active && (question.dataset.failedStage || active.progressText) ? active.text : question.textContent;
    const group = document.createElement("div");
    group.className = "past-choices";
    const labels = new Map<number, HTMLElement>();
    for (const button of buttons) {
      const label = document.createElement("span");
      label.className = "past-option";
      label.textContent = button.textContent;
      group.append(label);
      labels.set(Number(button.dataset.action!.split("-")[1]), label);
    }
    entry.append(title, group);
    log.append(entry);
    history = {entry, group, labels, generation, resultRevision: active?.id==="matches" ? currentSummary()?.revision : undefined};
  }
  function showPendingQuestion(generation:number, pending:boolean) {
    if (history?.generation!==generation) return;
    history.entry.hidden=!pending;
    history.group.hidden=pending;
  }
  function archive(previous: History | undefined = history) {
    if (!previous) return;
    previous.group.hidden = false;
    previous.entry.hidden = false;
    if (history === previous) history = undefined;
  }
  function record(previous: History | undefined, index: number, typed = false) {
    const selected = previous?.labels.get(index);
    if (!previous || !selected || !previous.entry.isConnected) return;
    selected.classList.add("chosen");
    selected.setAttribute("aria-label","Selected · " + selected.textContent);
    archive(previous);
    const answer = document.createElement("p");
    answer.className = "visitor";
    answer.textContent = (typed ? "Confirmed · " : "Selected · ") + selected.textContent;
    // A choice can synchronously open the next question before its click handler returns.
    log.insertBefore(answer, history?.entry.parentElement === log ? history.entry : null);
  }
  function finish() {
    clearProposal();
    refresh();
    requestAnimationFrame(() => {
      const target = local;
      if (!target.hidden) target.scrollIntoView({block:"nearest"});
    });
  }
  let clearBreakdown:(()=>void)|undefined;
  function refresh() {
    if (changingScope) return;
    const live = main.dataset.thread === "true" && (!main.dataset.view || main.dataset.view === "chat" || main.dataset.view === "all");
    // Details and step navigation change visibility, never who receives
    // the current answer. Preserve the draft as long as the task is the same.
    if (!live && main.dataset.thread === "true") return;
    const next = live ? current() : undefined;
    if (main.dataset.home === "true" && main.dataset.resting === "true") {
      main.dataset.guided = "false";
      return;
    }
    const updating = next?.id==="progress" && active?.id==="progress";
    if (!updating || next.progressCheck !== progressTurn?.check) progressTurn = undefined;
    const updatingResult=next?.id==="matches" && active?.id==="matches" && history?.resultRevision!==undefined && history.resultRevision===currentSummary()?.revision;
    const focused = document.activeElement;
    const progressAction = updating && focused instanceof HTMLButtonElement && choices.contains(focused)
      ? focused.textContent : undefined;
    const replaced = next?.owner !== previousOwner;
    if (replaced || (active && active.id !== next?.id)) clearProposal();
    previousOwner = next?.owner;
    if (!live) {
      planRequest?.abort();
      planRequest=undefined;
      version = "";
    }
    active = next;
    const privateMode = !!next;
    const privateHandle = element("#device-handle");
    privateHandle.hidden = !next?.localHandle;
    privateHandle.textContent = next?.localHandle ? "Only on this device · " + next.localHandle : "";
    main.dataset.guided = String(!!next);
    if (main.dataset.task !== (next?.id ?? "")) main.dataset.task = next?.id ?? "";
    choices.hidden = confirming !== undefined || !!draftOffer;
    if (!clearBreakdown || confirming !== undefined) question.hidden = confirming !== undefined;
    // Keep the original panels and alerts accessible. Only suppress controls
    // that are also presented in the current question.
    const mirrored = new Set(next?.choices?.map(([label]) => label));
    for (const button of Array.from(main.querySelectorAll<HTMLButtonElement>("#site-access button, #photo-checks button, #drafts .prepare-report"))) {
      button.toggleAttribute("data-mirrored", mirrored.has(button.textContent!));
    }

    results.refresh(next?.id, live);
    updateConversationMeter(local,next?.id);
    local.hidden = !privateMode;
    local.toggleAttribute("data-await-answer",!!next && !["paused","progress","limit","waiting"].includes(procedureFor(next.id)));
    edit.hidden = !live || !next;
    edit.textContent = "Edit on device";
    attach.hidden = !privateMode || !next?.file;
    if (next) input.placeholder = next.file === accounts.file ? "Reply or attach an account screenshot…" : next.file ? "Attach photos or ask a question…" : "Reply or ask about this step…";
    send.title = "Send this entire message to your AI";
    send.setAttribute("aria-label", "Send message");
    if (!next) { clearBreakdown?.(); clearBreakdown=undefined; element("#local-context").textContent = ""; if (live) archive(); version = ""; return; }
    const scopeState=scopeControls();
    const planText = next.id === "scope" ? describePlan(scopeState) : "";
    const localContext = element("#local-context");
    localContext.dataset.sitesSource=scopeSource.sites;
    localContext.dataset.methodSource=scopeSource.method;
    if (byline) byline.hidden = !planText && !next.sites;
    if (localContext.textContent !== planText) localContext.textContent = planText;
    const limitation=element("#photo-checks").querySelector('fieldset[data-phase="ready"][data-notice="limited"] [role="status"]')?.textContent;
    const taskTag = JSON.stringify([next.id,next.id==="matches" ? currentSummary()?.revision : undefined,next.text,next.notice,next.sites,next.available,next.identityStep,limitation,next.choices?.map(([label])=>label),
      scopeState.selected.map(s=>s.name),scopeState.face.checked,scopeState.copy.checked]);
    const sourceTag = JSON.stringify(scopeSource);
    const tag = JSON.stringify([taskTag,sourceTag]);
    if (tag === version && !replaced) {
      // The same registration can receive thousands of progress updates.
      // Keep the turn, focus and outstanding conversation intact.
      if (next.progressText && question.textContent!==next.progressText) question.textContent=next.progressText;
      return;
    }
    const sourceOnly = !replaced && lastStage?.task === taskTag && lastStage.source !== sourceTag;
    lastStage = {task:taskTag,source:sourceTag};
    if (sourceOnly) invalidate();
    clearBreakdown?.();
    clearBreakdown=undefined;
    if (confirming !== undefined || draftOffer) clearProposal();
    if ((updating || updatingResult) && history?.entry.hidden) {
      history.entry.remove();
      history = undefined;
    }
    if (confirmingAnswer && history) {
      // The scope changed but this proposed answer is for the original question.
      history.generation = occurrence + 1;
    } else archive();
    const generation = ++occurrence;
    local.dataset.question = String(generation);
    // Only a redraw within this same lookup advances the display-only
    // ticket. Explicit edits and resets increment revision independently.
    if (progressTurn?.revision === revision) progressTurn.revision++;
    revision++;
    version = tag;
    delete question.dataset.failedStage;
    missingQuestion = false;
    requestAnimationFrame(() => {
      const focus = document.activeElement;
      const reading = focus && focus !== document.body && !form.contains(focus) && !local.contains(focus);
      if (!updating && !reading && version === tag && !local.hidden && !document.querySelector("dialog[open]") && !results.open())
        local.scrollIntoView({block:"nearest"});
    });
    choices.replaceChildren();
    const step = procedureFor(next.id);
    const planner = planners.get(form);
    const all = (next.choices ?? []).map(([name])=>name);
    const offeredNames = knownChoices(all);
    if (step === "photos" && next.file?.multiple && !next.file.files?.length && next.offerUpload) offeredNames.unshift("Attach photos");
    const stalePrompt = initialPrompt && initialPrompt.scope !== scopeKey();
    const proposedPrompt = stalePrompt ? undefined : initialPrompt?.prompt;
    const manualPlan = deferPlanning || sourceOnly || stalePrompt;
    initialPrompt=undefined;
    // Planner has already ranked the questions or there is only one left.
    // Never bill another request just to reword a known control or consent.
    // Keep a validated prompt supplied with the initial or dynamic plan.
    const fixed = ["subject","region","intimate","sites","method","scope","connect","photos"].includes(step);
    const {selected,face,copy}=scopeState;
    const context:StepContext = {step,choices:offeredNames, available:next.available,identityStep:next.identityStep,
      sites:selected.map(s=>s.name==="SOCIAL"?"Weave":"Frame"),
      method:face.checked ? (copy.checked ? "both" : "face") : copy.checked ? "copy" : "none",
      ...(step==="matches" ? { result:currentSummary() } : {scopeSource})};
    const key=JSON.stringify(context);
    const proposed=proposedPrompt===undefined || next.available ? undefined : readPlan(JSON.stringify(proposedPrompt),context);
    const wantsPlan = planner && !confirmingAnswer && (next.available ||
      (offeredNames.length > 0 && (fixed ? proposed || lastPlan?.key===key :
        next.notice || step==="issue" || step==="matches")));
    if (wantsPlan && manualPlan && next.available) {
      question.textContent = deferPlanning ?
        "Your AI connection changed. Ask the new model for the next question when you’re ready. Charges may apply." :
        "The plan changed. Ask for the next question when you’re ready. Charges may apply.";
      const resume = document.createElement("button");
      resume.type = "button";
      resume.textContent = "Ask for the next question";
      resume.onclick = () => {
        if (!resume.isConnected || !isCurrent(next, generation) || send.disabled) return;
        deferPlanning = false;
        version = "";
        refresh();
      };
      choices.append(resume);
      return;
    }
    if (wantsPlan && !manualPlan) {
      if (key!==planKey) { invalidate(); planKey=key; }
      if (step==="matches" && summaryAttempt?.key===key) lastPlan=summaryAttempt.plan;
      let attempted=false;
      if (proposedPrompt !== undefined) {
        if (proposed) lastPlan={key,...proposed};
        // Do not automatically pay for another try at the same question.
        attempted=!next.available && !!proposedPrompt && typeof proposedPrompt==="object" &&
          "question" in proposedPrompt && proposedPrompt.question===step;
      }
      const showRetry=(cause:string)=>{
        const fallback=[limitation,next.text,next.notice].filter(Boolean).join(" ");
        question.dataset.failedStage="true";
        question.textContent=cause+" Your answers are unchanged. Retrying may incur AI charges.\n"+fallback;
        const retry=document.createElement("button");
        retry.type="button";
        retry.dataset.stageRetry="true";
        retry.textContent=step==="matches" ? "Retry AI summary" : "Retry question";
        retry.onclick=()=>{
          if(!retry.isConnected || planKey!==key) return;
          if(step==="matches") summaryAttempt=undefined;
          version="";
          refresh();
        };
        choices.replaceChildren(retry);
        missingQuestion=!!next.notice && next.id==="identity";
        renderChoices(next,missingQuestion ? new Set(["Not now"]) : undefined);
      }
      if (!lastPlan) {
        question.textContent = step==="matches" ? [next.text,next.notice].filter(Boolean).join(" ") : "Planning the next step…";
        if(step==="matches") {
          if (!planRequest && summaryAttempt?.key===key) {
            showRetry(summaryAttempt.failure ?? "The AI summary was interrupted.");
            return;
          }
          summaryAttempt={key};
          renderChoices(next);
        }
        if (planRequest) return;
        const owner=planRequest=new AbortController();
        const deadline=AbortSignal.timeout(25000);
        const priorFailure=planner.session.view().modelFailure;
        // Apply all synchronous facts from this turn before issuing a single stage request.
        void Promise.resolve().then(()=>attempted || owner.signal.aborted ? undefined : planControls(planner.session,planner.network,context,AbortSignal.any([owner.signal,deadline])))
          .catch(()=>undefined).then(answer=>{
          if (owner.signal.aborted || planRequest!==owner || planKey!==key ||
              (context.scopeSource && (context.scopeSource.sites!==scopeSource.sites || context.scopeSource.method!==scopeSource.method)) ||
              main.dataset.thread!=="true" || current()?.id!==next.id) return;
          planRequest=undefined;
          if (!answer) {
            const failure=planner.session.view().modelFailure;
            const cause=deadline.aborted ? "Planner · The AI timed out after 25 seconds while preparing the next question." :
              failure && failure!==priorFailure ? "Planner · "+modelHints[failure.kind] :
              step==="matches" ? "Planner · The AI summary couldn’t be verified. The counts below come from this device." :
              "Planner · The AI response didn’t match the format or choices for this step.";
            if (step==="matches") {
              summaryAttempt={key,failure:cause};
              version="";
              refresh();
            } else showRetry(cause);
            return;
          }
          if (next.available) {
            const id=answer.question as IntakeQuestion;
            const options=next.available[id];
            if (!options || JSON.stringify(current()?.available)!==JSON.stringify(next.available)) {
              invalidate(); version=""; refresh(); return;
            }
            selectedQuestion=id;
            context.choices=options;
            context.step=id==="identity" && next.identityStep ? next.identityStep : answer.question;
            context.identityStep=undefined;
            context.available=undefined;
            planKey=JSON.stringify(context);
          }
          lastPlan={key:planKey,...answer};
          if(step==="matches") summaryAttempt={key,plan:lastPlan};
          version="";
          refresh();
        });
        return;
      }
      offered=new Set(lastPlan.actions);
      displayed=lastPlan.reply;
      if (step==="matches") displayed = resultHeadline(lastPlan.reply);
      if(lastPlan.fallback) { displayed=next.text; offered=undefined; }
      // A paraphrase can reverse the meaning of Yes or narrow a grant.
      if (step==="subject" || step==="region" || step==="intimate" ||
          step==="scope" || step==="photos" || step==="connect") displayed=next.text;
    } else {
      invalidate();
      displayed=next.progressText || next.text;
    }
    if(next.notice) displayed+=" "+next.notice;
    question.textContent = limitation ? limitation+" "+displayed : displayed;
    if (step==="matches" && wantsPlan && !manualPlan && !lastPlan?.fallback) clearBreakdown=showBreakdown(question,log);
    renderChoices(next, offered);
    if (progressAction) {
      Array.from(choices.querySelectorAll("button")).find(b=>b.textContent===progressAction)?.focus({preventScroll:true});
    }
    function renderChoices(next:Task, visibleActions?:Set<string>) {
      const buttons = Array.from((next.choices ?? []).entries());
      const destinations = new Map<number, HTMLElement>();
      if (next.sites) {
        const heading = document.createElement("h3");
        heading.textContent = "Connect each site";
        choices.append(heading);
        for (const site of next.sites) {
          const card = document.createElement("section");
          card.className = "connection-card";
          const title = document.createElement("strong");
          title.textContent = site.name;
          const summary = document.createElement("p");
          summary.textContent = site.summary;
          card.append(title,summary);
          choices.append(card);
          for (const index of site.actions) destinations.set(index,card);
        }
        if (next.singleSiteNote) {
          const note = document.createElement("p");
          note.textContent = next.singleSiteNote;
          choices.append(note);
        }
      }
      if (visibleActions) {
        const order = [...visibleActions];
        const rank = (name:string) => visibleActions.has(name) ? order.indexOf(name) : order.length;
        buttons.sort((a,b) => rank(a[1][0])-rank(b[1][0]));
      }
      for (const [i, [name]] of buttons) {
        if (visibleActions && offeredNames.includes(name) && !visibleActions.has(name)) continue;
        const link = next.links?.[i];
        if (link) {
          const see = link.cloneNode(true) as HTMLAnchorElement;
          see.textContent = "View " + (next.links!.length > 1 ? name : "post");
          choices.append(see);
        }
        const button = document.createElement("button");
        button.type = "button";
        button.dataset.action = generation + "-" + i;
        button.textContent = step==="subject" && name==="Yes" ? "Yes · I am 18 or older and acting for myself" :
          step==="region" && name==="Yes" ? "Yes · I live in the United States" :
          step==="intimate" && name==="Yes" ? "Yes · Private intimate material is involved" :
          step==="intimate" && name==="No" ? "No · No private intimate material is involved" : name;
        button.onclick = () => {
          if (!button.isConnected || version !== tag || !active || confirming !== undefined || !local.checkVisibility() || !isCurrent(next, generation)) return;
          const action = (next.progressText ? active : next).choices?.[i];
          if (!action) return;
          if (next.id === "identity" && !next.notice && i === 1) {
            const original = history;
            device.open("identity", () => {
              if (original?.generation === generation) record(original, i);
            });
            return;
          }
          revision++;
          lastAnswer = undefined;
          if (active.id === "matches" && (name==="Review possible matches" || name==="View investigation")) {
            const review: [string,()=>void][] = investigation.reviewChoices().map(([label,run])=>[label,()=>{
              if(send.disabled || !isCurrent(next,generation) || run()===false) return;
              revision++;
              finish();
            }]);
            results.show(name==="Review possible matches"?"matches":"all",button,review);
            return;
          }
          const previous = history;
          selectedQuestion = undefined;
          deferPlanning = false;
          if (action[1]() === false) {
            notice.textContent = "That action is no longer available. Check the current step.";
            return;
          }
          if (previous?.generation === generation) record(previous, i);
          if (generation === occurrence) version = "";
          finish();
        };
        if (destinations.has(i) && /^(?:Connect|Reconnect) /.test(name)) button.className = "connect-action";
        (destinations.get(i) ?? choices).append(button);
      }
      if (!confirmingAnswer || !history) remember(generation);
    }
  }
  edit.onclick = () => { device.open(); };
  attach.onclick = () => active?.file?.click();
  const thread = element("#consultation");
  const fileDrag = (e:DragEvent) => e.dataTransfer?.types.includes("Files");
  for (const type of ["dragover","drop"] as const) document.addEventListener?.(type, e => {
    if (fileDrag(e)) e.preventDefault();
  });
  thread.addEventListener("dragover", e => {
    if (fileDrag(e)) { e.preventDefault(); if(e.dataTransfer)e.dataTransfer.dropEffect=active?.file ? "copy":"none"; }
  });
  thread.addEventListener("drop", e => {
    if (!fileDrag(e)) return;
    e.preventDefault();
    const file = active?.file;
    if (!file || file.disabled || !e.dataTransfer || !file.isConnected || main.dataset.thread!=="true") return;
    const joined = new DataTransfer();
    const incoming = Array.from(e.dataTransfer.files);
    if (!incoming.length) return;
    if (file.multiple) for (const f of Array.from(file.files ?? [])) joined.items.add(f);
    for (const f of incoming) joined.items.add(f);
    file.files = joined.files;
    file.dispatchEvent(new Event("change",{bubbles:true}));
  });
  const publicComposer = () => main.dataset.thread === "true" || (!active && directQuestions());
  let composing=false;
  input.addEventListener("compositionstart",()=>{composing=true;});
  input.addEventListener("compositionend",()=>{composing=false;});
  input.addEventListener("keydown", event => {
    if (event.key !== "Enter" || event.shiftKey || event.isComposing || event.keyCode===229 || composing || !publicComposer()) return;
    event.preventDefault();
    if (!event.repeat && !send.disabled) form.requestSubmit();
  });
  form.addEventListener("submit", event => {
    const message = retries.get(event)?.message ?? input.value;
    const raw = message.trim();
    const task = active;
    if (planRequest && task?.id==="matches" && raw && !send.disabled && !composing) {
      invalidate();
    }
    if (planRequest) notice.textContent="Planning the next step. Your message is still here. Send it when planning finishes.";
    if (!element("#device-edit").hidden || planRequest || composing || !raw || !publicComposer() || form.hidden || form.inert || send.disabled ||
        (task && (current()?.id !== task.id || main.dataset.thread !== "true"))) {
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    // A follow-up can retract an unconfirmed answer without changing the
    // question. Retire that turn's callbacks and offer the original choices.
    if (confirming !== undefined) revision++;
    if (confirming !== undefined || draftOffer) clearProposal();
    outgoing.set(event, {message,remaining:""});
    if (!task) return;
    let turn=revision;
    let generation=occurrence;
    const edits=editsFor(task);
    const options=Object.keys(edits) as Edit[];
    let combined: {edit:Edit; answer:string} | undefined;
    let nameAfterEdit: string | undefined;
    const step=procedureFor(task.id);
    const snapshot=resultStep(step) ? currentSummary() : undefined;
    const receipt=()=>{
      const records=element("#drafts").querySelectorAll("article[data-request]");
      return records.length ? Array.from(records).some(row=>row.getAttribute("data-confirmed")==="true") : undefined;
    };
    const confirmed=resultStep(step) ? receipt() : undefined;
    const check = step==="progress" && snapshot ? task.progressCheck : undefined;
    const progress = check?.();
    const ticket = check && progress ? {revision,check} : undefined;
    progressTurn = ticket;
    const scope = ticket && scopeKey();
    const live=()=>revision===turn && isCurrent(task,generation) &&
      (!resultStep(step) || ((progress ? progress() : currentSummary())===snapshot && receipt()===confirmed));
    const answers = step==="issue" && task.choices?.some(([name])=>name===unsure) ? [unsure] :
      ["subject","region","intimate","self","sites","method","private","ageAtCreation","consent","medium","operator","unauthorized","captureOther"].includes(step)
      ? knownChoices((task.choices??[]).map(([name])=>name)) : [];
    const confirmStatement = (value=raw, run?:()=>unknown, source=task) => {
      const confirm = document.createElement("button");
      confirm.type = "button";
      confirm.textContent = step==="change" ? "I confirm someone else made this change without my permission · "+value : "Confirm · "+(run ? task.text+" · " : "")+value;
      confirm.onclick = () => {
        if (!confirm.isConnected || send.disabled || !live() || confirming !== generation || (!run && !task.reply)) return;
        const previous = history;
        const match = run ? source.choices?.findIndex(([, act]) => act === run) : undefined;
        if (run ? run()===false : !task.reply?.(value,step==="change" ? value.trim() : undefined)) {
          notice.textContent="Please give a specific answer for this post or leave it on hold.";
          return;
        }
        if (run) {
          selectedQuestion = undefined;
          if (previous?.generation === generation && match !== undefined) record(previous, match, true);
        }
        revision++;
        finish();
      };
      const cancel = document.createElement("button");
      cancel.type = "button";
      cancel.textContent = "Change answer";
      cancel.onclick = () => {
        if (!cancel.isConnected || !live() || confirming !== generation) return;
        clearProposal();
        choices.querySelector("button")?.focus({preventScroll:true});
      };
      confirming = generation;
      showPendingQuestion(generation,true);
      question.hidden = true;
      choices.hidden = true;
      notice.replaceChildren(confirm, cancel);
    };
    questionsForAI.set(event, {confirmedMessage:message,step,answers,options,
      ...(step==="change" && task.postQuestion && {postQuestion:task.postQuestion}),
      // Keep the original question above the typed answer while the live
      // controls are unavailable. The history contains text only.
      waiting(pending) {
        if (answers.length && confirming!==generation) showPendingQuestion(generation,pending);
      },
      result:snapshot,receiptConfirmed:confirmed,current:live,
      ...(ticket && progress && {progressSummary() {
        if (ticket !== progressTurn || ticket.revision !== revision || main.dataset.thread !== "true" ||
            receipt() !== confirmed || scopeKey() !== scope) return;
        const now=current();
        if (now?.id==="progress" && now.progressCheck===ticket.check && now.owner?.isConnected) return progress();
      }}),
      ...(resultStep(step) && step!=="change" && {offerReview(sites:readonly ("Weave"|"Frame")[],accept:()=>boolean,canSaveCriteria=false) {
        const buttons=investigation.reviewChoices(sites,accept).map(([label,run])=>{
          const button=document.createElement("button");
          button.type="button";
          button.textContent=label;
          button.onclick=()=>{
            if(!button.isConnected || send.disabled || !live()) return;
            if(run()===false) {clearProposal(); return;}
            revision++;
            finish();
          };
          return button;
        });
        if (canSaveCriteria) {
          const save=document.createElement("button");
          save.type="button";
          save.textContent="Save review criteria only";
          save.onclick=()=>{
            if (!save.isConnected || send.disabled || !live()) return;
            if (!accept()) {clearProposal(); return;}
            revision++;
            element("#drafts").dispatchEvent?.(new Event("review-focus"));
            finish();
          };
          buttons.unshift(save);
        }
        const cancel=document.createElement("button");
        cancel.type="button";
        cancel.textContent="Not now";
        cancel.onclick=()=>{if(cancel.isConnected) clearProposal();};
        draftOffer=cancel;
        choices.hidden=true;
        const unavailable=sites.flatMap(label=>{
          const site=label==="Weave" ? "SOCIAL" : "VIDEO";
          if (investigation.canRequest(site)) return [];
          const allowed=element("#site-access").querySelector<HTMLInputElement>('[data-prepare-site="'+site+'"]')?.checked;
          return [allowed ? label+" already has preparation permission. Return to its review to continue." :
            label+" is unavailable. Check site access and current matches."];
        });
        const instructions=buttons.length ? (sites.length ? "Review this proposal. Nothing will be sent." :
          "Choose a review order. Nothing will be sent.") :
          unavailable.length ? "" : "Preparation is unavailable. Check site access and the current matches.";
        notice.replaceChildren([instructions,...unavailable].filter(Boolean).join(" "), ...buttons,cancel);
      }}),
      ...(step==="matches" && {offerDraft(code:Edit, apply:()=>boolean) {
        const [,site,reason]=code.split(":");
        const concern=reason==="SYNTHETIC" ? " for possible alterations" :
          reason==="NCII" ? " for private intimate images" : "";
        const review=draftOffer=document.createElement("button");
        const keep=document.createElement("button");
        review.type=keep.type="button";
        review.textContent="Review "+site+" preparation"+concern;
        keep.textContent="Keep current review";
        const valid=()=>review.isConnected && draftOffer===review && !send.disabled && live();
        review.onclick=()=>{
          if (!valid()) return;
          clearProposal();
          if (!apply()) notice.textContent="This preparation is no longer available. Check your results.";
        };
        keep.onclick=()=>{ if (valid()) clearProposal(); };
        choices.hidden=true;
        notice.replaceChildren("Check the proposed scope. No preparation or submission has started. ",review,keep);
      }}),
      accept(result) {
        if (!live()) return false;
        deferPlanning = false;
        if(question.dataset.failedStage) {
          delete question.dataset.failedStage;
          question.textContent=[task.text,task.notice].filter(Boolean).join(" ");
          choices.querySelector("[data-stage-retry]")?.remove();
        }
        if (step === "identity" && result && typeof result === "object" && "proposedName" in result) {
          const name = result.proposedName;
          if (typeof name !== "string" || (name && !message.includes(name))) return false;
          if ("edit" in result) nameAfterEdit = name;
          else if (!facts.offerName(name)) return false;
          return true;
        }
        if (result && typeof result==="object" && "edit" in result && "answer" in result) {
          const edit=compoundEdit(result,step,options,answers);
          const answer=result.answer;
          if (!edit || missingQuestion || intake.hidden || task.id!==step || typeof answer!=="string" ||
              !proposedAnswer(task,answer,answers) || !intakeEdits(task)[edit]) return false;
          combined={edit,answer};
          return true;
        }
        if (missingQuestion || !result || typeof result!=="object" || "edit" in result) return true;
        if (step==="change" && "statement" in result && result.statement===true && task.reply) confirmStatement();
        if ("answer" in result) {
          const answer=result.answer;
          if (answer==="verbatim" && task.reply && ["description","timeRange","accounts","capture"].includes(step)) confirmStatement();
          else if (typeof answer==="string" && answers.includes(answer)) {
            const act=proposedAnswer(task,answer,answers);
            if (act) confirmStatement(answer,act);
          }
        }
        return true;
      },
      apply(code, confirmReview) {
        if (!live()) return false;
        const run=combined ? intakeEdits(task)[code] : edits[code];
        if (!run || (combined && combined.edit!==code)) return false;
        // A longer answer to one question may also revise a choice the
        // visitor already made. Show both values before replacing that choice.
        const pair=scopes.find(s=>s.code===code);
        if (pair && (step==="method" || step==="sites")) {
          const {selected,face,copy}=scopeControls();
          const site=selected.length===2 ? "both" : selected[0]?.name==="SOCIAL" ? "Weave" :
            selected[0]?.name==="VIDEO" ? "Frame" : "none";
          const method=face.checked ? (copy.checked ? "both" : "face") : copy.checked ? "copy" : "none";
          if ((step==="method" && siteSelected && site!==pair.site) ||
              (step==="sites" && methodSelected && method!==pair.method)) {
            confirmStatement(siteLabels[pair.site]+" · "+methodLabels[pair.method],run);
            return true;
          }
        }
        const keepQuestion=combined && task.id===selectedQuestion ? selectedQuestion : undefined;
        revision++;
        const ok=run(confirmReview);
        if (ok !== false && nameAfterEdit !== undefined) facts.offerName(nameAfterEdit);
        if (ok !== false && !intake.hidden && (code.startsWith("scope:") || code.startsWith("method:") ||
            (code.startsWith("sites:") && code !== "sites:review"))) {
          const {selected,face,copy} = scopeControls();
          const where = siteSelected ? selected.map(site => site.name === "SOCIAL" ? "Weave" : "Frame").join(" and ") : "Sites still open";
          const how = [face.checked && "face",copy.checked && "copy"].filter(Boolean).join(" and ");
          const change = document.createElement("p");
          change.className = "scope-change";
          change.textContent = "Updated plan · " + (where || "No public search") +
            (where ? " · " + (methodSelected ? how || "No photo comparison" : "Method still open") : "") + ". Site access and photo comparison still need permission.";
          log.append(change);
        }
        if (!combined || ok===false) { refresh(); return ok; }
        // Face-only discovery removes an unanswered private question. Preserve
        // an explicit proposed answer only until the visitor resolves it.
        if (task.id==="intimate") correctingIntimate=true;
        if (keepQuestion && !intake.hidden) selectedQuestion=keepQuestion;
        confirmingAnswer=true;
        try { refresh(); } finally { confirmingAnswer=false; }
        const next=current();
        if (intake.hidden || active?.id!==task.id || next?.id!==task.id || next.text!==task.text ||
            main.dataset.thread!=="true") return ok;
        const act=proposedAnswer(next,combined.answer,knownChoices((next.choices??[]).map(([name])=>name)));
        if (act) {
          turn=revision;
          generation=occurrence;
          confirmStatement(combined.answer,act,next);
        }
        return ok;
      }});
  }, true);
  intake.addEventListener("change", event=>{
    const control=event.target;
    if(control instanceof HTMLSelectElement && control.name==="intimate" && control.value) correctingIntimate=false;
  });
  intake.addEventListener("input", () => { revision++; lastAnswer = undefined; selectedQuestion = undefined; });
  new MutationObserver(()=>refresh()).observe(main,{attributes:true,attributeFilter:["data-view"]});
  const observer = new MutationObserver(() => { if (main.dataset.thread === "true" && intake.hidden) refresh(); });
  for (const id of ["#site-access","#checks","#drafts","#photo-checks","#case-guidance","#lookup-error"]) {
    observer.observe(element(id),{childList:true,subtree:true,attributes:true,attributeFilter:["disabled","data-phase","hidden"]});
  }
  for (const id of ["#account-review","#exclusion-editor"]) {
    new MutationObserver(()=>{ if (main.dataset.thread==="true") refresh(); })
      .observe(element(id),{attributes:true,attributeFilter:["hidden"]});
  }
  element("#photo-checks").addEventListener("change", refresh);
  intake.addEventListener("change", event => {
    const control = event.target;
    lastAnswer = control instanceof HTMLSelectElement && control.value
      ? fields.find(field => control === intake.querySelector('[name="' + field + '"]')) : undefined;
    refresh();
  });
  return {
    refresh, openDevice: device.open, closeDevice: () => device.close(false), offerName:facts.offerName,
    planQuestions(order: IntakeQuestion[], prompt?: unknown) {
      selectedQuestion = undefined;
      plan = [...order];
      initialPrompt = prompt === undefined ? undefined : {prompt,scope:scopeKey()};
    },
    proposeSearch(search: Search) {
      if (intake.hidden || element("#suggested").hidden) return false;
      const { sites, selectMethod, selectSites } = scopeControls("proposed");
      if (search.startsWith("method:")) return selectMethod(search.split(":")[1]);
      if (search.startsWith("scope:")) {
        const apply = scopeEdits(sites, selectSites)[search];
        return apply ? apply() : false;
      }
      const target = search === "sites:Weave" ? "SOCIAL" : search === "sites:Frame" ? "VIDEO" : "both";
      return selectSites(target);
    },
    procedure(event: Event) { return questionsForAI.get(event); },
    clearDrafts() { device.close(false); element("#device-handle").replaceChildren(); archive(); deferPlanning = true; clearProposal(); occurrence++; initialPrompt=undefined; summaryAttempt=undefined; invalidate(); results.reset(); revision++; version=""; input.value = notice.textContent = ""; },
  };
}
