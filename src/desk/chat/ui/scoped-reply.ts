import { clearResults, canReviewMatches, matchVersion, matchSite, resultReady, summaryText } from "./conversation-results.ts";
import type { Site } from "../../../platform/common.ts";
import { element } from "./panel.ts";
import { faceRisk } from "./permission-guide.ts";
import { confirmChange } from "./change-help.ts";
import { draftText, pendingApproval, postQuestions, type Proposal } from "./scoped-answers.ts";

import { binding, withdrawal, type Command } from "./lookup-command.ts";
// A progress element is replaced after each read. Only the running lookup
// can associate the replacements with the same grant-checked operation.
export type ProgressCheck = () => (() => import("../review-turn.ts").Counts | undefined) | undefined;
const progressChecks = new WeakMap<Element,ProgressCheck>();
export function bindProgress(element: Element, check: ProgressCheck) {
  progressChecks.set(element,check);
}
export type Option = [string, () => unknown, Command?];
export type Prompt = {
  id: string;
  text: string;
  postQuestion?: string;
  // A changing byte count is not a new question or permission.
  progressText?: string;
  progressCheck?: ProgressCheck;
  notice?:string;
  proposedName?: string;
  localHandle?: string;
  owner?: Element;
  choices?: Option[];
  file?: HTMLInputElement;
  reply?: (raw: string, confirmed?:string) => boolean;
  links?: HTMLAnchorElement[];
  proposal?: Proposal;
  buttonOnly?: string[];
  offerUpload?:boolean;
  connection?:"new"|"renew";
  sites?:{name:string; summary:string; actions:number[]}[];
  singleSiteNote?:string;
};

function click(control: HTMLButtonElement | HTMLInputElement) {
  if (control.disabled || !control.isConnected || control.hidden) return false;
  control.click();
  return true;
}

function option(button: HTMLButtonElement): Option {
  return [button.textContent!, () => click(button), binding(button)?.key];
}

// Keep account details on the device. Only fixed control labels can be
// projected into a planning request, never a connection row or a login.
function connectionPrompt(area: HTMLElement): Prompt | undefined {
  if (area.hasAttribute("data-single-site")) return;
  const entries = Array.from(area.querySelectorAll<HTMLElement>("[data-lookup-site]"));
  const pending = area.querySelector<HTMLButtonElement>(".cancel-connection");
  const first = pending ?? area.querySelector<HTMLButtonElement>(".connect-site:enabled");
  if (!first || !entries.length) return;
  const choices: Option[] = [];
  const sites: NonNullable<Prompt["sites"]> = [];
  const states: string[] = [];
  let renew = false;
  for (const row of entries) {
    const name = row.dataset.lookupSite!;
    if (name !== "Weave" && name !== "Frame") continue;
    const action = row.querySelector<HTMLButtonElement>(".connect-site:enabled, .cancel-connection:enabled");
    const image = action && row.querySelector<HTMLInputElement>('input[type="checkbox"]:enabled');
    const connected = withdrawal(area,name);
    const images = image ? image.checked : row.dataset.images === "true";
    const actions:number[] = [];
    const add = (label:string, control:HTMLInputElement|HTMLButtonElement) => {
      actions.push(choices.length);
      choices.push([label,()=>click(control)]);
    };
    const details = Array.from(row.childNodes).filter(n=>n.nodeType===3).slice(1).map(n=>n.textContent).join("").trim();
    const controlState = row.querySelector("[data-connection-state]")?.firstChild;
    const feedback = controlState?.nodeType===3 ? controlState.textContent : "";
    const status = [details,feedback].filter(Boolean).join(" ");
    if (action) {
      add(action.textContent!,action);
      if (image) add((images ? "Exclude" : "Include")+" images on "+name,image);
      if (action.dataset.connection === "renew" || row.dataset.connection==="blocked") renew = true;
    }
    if (connected) add(connected.button.textContent!,connected.button);
    const summary = [row.dataset.access,images ? "Includes images. Comparison needs separate permission." : "Images not included.",status].filter(Boolean).join(" ");
    sites.push({name,summary,actions});
    states.push(name+"-"+row.dataset.connection+"-"+images);
  }
  if (!choices.length) return;
  const single = area.querySelector<HTMLButtonElement>("button.use-one:enabled");
  if (single) choices.push(option(single));
  return {
    owner:first, id:pending ? "waiting" : "connect-"+states.join("-"),
    connection:renew ? "renew" : "new", sites, choices,
    singleSiteNote:single?.parentElement?.firstChild?.textContent ?? undefined,
    text:pending ? "Finish signing in or cancel that connection." : "Connect each site separately. This allows only the checks shown, not a report.",
    buttonOnly:choices.map(([label])=>label),
  };
}

// A typed choice must equal the current UI label. Only the active text field
// accepts data. The conversation layer binds typed answers and model proposals.
export function investigationTurns(options?:{guided:boolean}) {
  const guided = options?.guided;
  type Request = {site:Site; version:string; signal:AbortSignal; concern?:"SYNTHETIC"|"NCII"; allowed:boolean};
  let requestState:Request|undefined;
  const queue = new Map<Site,Request>();
  const label = (site:Site) => site==="SOCIAL" ? "Weave" : "Frame";
  const sites = ["SOCIAL","VIDEO"] as const;
  function activate(item:Request|undefined) {
    requestState=item;
    if(item) drafts.dataset.focusSite=item.site;
    else delete drafts.dataset.focusSite;
  }
  function samePermission(item:Request) {
    return !item.signal.aborted && signalFor(item.site)===item.signal &&
      preparation(item.site)?.checked===item.allowed;
  }
  function valid(item:Request) {
    return samePermission(item) && matchVersion(item.site)===item.version;
  }
  function reviewChoices(order:readonly ("Weave"|"Frame")[]=[], accept=()=>true):Option[] {
    const possible=sites.filter(canRequest);
    const start=(sequence:readonly Site[]):Option[1]=>{
      const entries=sequence.map(site=>({site,signal:signalFor(site)!,version:matchVersion(site),allowed:false}));
      return ()=>{
        if (!entries.every(entry=>canRequest(entry.site) && valid(entry)) || !accept()) return false;
        for(const [site,entry] of queue) if(!entry.allowed) queue.delete(site);
        for (const entry of entries) queue.set(entry.site,entry);
        activate(entries[0]);
        return true;
      };
    };
    const choices:Option[]=[];
    // Confirmation must commit the same sites and order as the request
    // passed to review. The general results screen still offers all choices.
    if (order.length) {
      const requested=order.map(name=>possible.find(site=>label(site)===name));
      const [first,second]=requested;
      if (requested.length===1 && first) choices.push(["Review "+label(first)+" only",start([first])]);
      if (requested.length===2 && first && second && first!==second)
        choices.push(["Review both · "+label(first)+" first",start([first,second])]);
      return choices;
    }
    if(possible.length===2) for(const site of sites)
      choices.push(["Review both · "+label(site)+" first",start([site,site==="SOCIAL"?"VIDEO":"SOCIAL"])]);
    for(const site of possible) choices.push(["Review "+label(site)+" only",start([site])]);
    return choices;
  }
  const signalFor=(site:Site)=>withdrawal(access,site==="SOCIAL"?"Weave":"Frame")?.signal;
  const preparation=(site:Site)=>Array.from(access.querySelectorAll<HTMLInputElement>("[data-prepare-site]"))
    .find(control=>control.dataset.prepareSite===site && control.isConnected && !control.disabled && !control.hidden);
  function canRequest(site:Site) {
    const control=preparation(site);
    return !!guided && !!control && !control.checked && !!signalFor(site) && !!resultReady() &&
      (matchSite(site) || !!drafts.querySelector(".prepare-report[data-site="+site+"]"));
  }
  function request(site:Site, concern?:"SYNTHETIC"|"NCII") {
    const signal=signalFor(site);
    if (!signal || !canRequest(site)) return false;
    const item={site,signal,concern,allowed:false,version:matchVersion(site)};
    activate(item);
    queue.set(site,item);
    return true;
  }
  function live(state:Request) {
    return requestState===state && valid(state) && !!resultReady();
  }
  function applyConcern(state:Request,button:HTMLButtonElement) {
    if (!state.allowed || !live(state) || !matchSite(state.site) || !button.dataset.concern ||
        (state.concern && state.concern!==button.dataset.concern) || button.disabled || button.hidden || !button.isConnected) return false;
    state.concern=undefined;
    access.dataset.reviewSite=state.site;
    try { return click(button); } finally {delete access.dataset.reviewSite;}
  }
  function applyPending(state:Request) {
    if (!state.concern) return;
    const action=Array.from(access.querySelectorAll<HTMLButtonElement>("button"))
      .find(b=>b.dataset.concern===state.concern);
    if (action) applyConcern(state,action);
  }
  const access = element("#site-access");
  const photos = element("#photo-checks");
  const drafts = element("#drafts");
  const skipped = new Set<string>();
  let reviewedReceipt = "";
  // The draft panel rebuilds its controls after every approval. Bind a hold
  // to its field and target set for this case, never to a transient element.
  const deferred = new Set<string>();
  const keyFor = (field: HTMLElement) => JSON.stringify([field.getAttribute("name"), field.dataset.scope,
    field.closest("label")?.firstChild?.textContent]);
  const reset = () => { queue.clear(); activate(undefined); clearResults(); reviewedReceipt = ""; skipped.clear(); deferred.clear(); };
  element("#intake").addEventListener("reset", reset);
  element("#intake").addEventListener("eligibility-reopened", reset);
  element("#edit-intake").addEventListener("click", reset);
  function prompt(): Prompt {
    if (requestState && !live(requestState)) activate(undefined);
    const stateAtPrompt=requestState;
    const requested=stateAtPrompt?.site;
    const cancel=()=>{
      if(stateAtPrompt!==requestState) return;
      if(stateAtPrompt) stateAtPrompt.concern=undefined;
      activate(undefined);
    };
    const progress = access.querySelector(".working");
    const error = element("#lookup-error").textContent;
    const guidance = element("#case-guidance").textContent;
    const state = (text: string) => ({ id: "progress", text });
    const renewal=access.querySelector<HTMLElement>(".photo-renewal-confirm");
    if (renewal) {
      const choices=Array.from(renewal.querySelectorAll<HTMLButtonElement>("button:enabled"),option);
      return {id:"photo-renewal",owner:renewal,text:renewal.querySelector("p")?.textContent ?? "Review photo access.",
        choices,buttonOnly:choices.map(([name])=>name)};
    }
    const busy=access.querySelector(".photo-renewal-busy");
    if(busy) return state(busy.textContent ?? "Requesting photo access…");
    if (progress) {
      const pause = access.querySelector<HTMLButtonElement>(".pause-investigation");
      return {...state(progress.textContent!), owner:progress, progressCheck:progressChecks.get(progress),
        choices:pause && binding(pause)?.key === "pause" ? [option(pause)] : []};
    }
    const held = access.querySelector(".pause-unconfirmed");
    if (held) {
      const choices:Option[] = [];
      for (const name of ["Weave","Frame"] as const) {
        const control = withdrawal(access,name)?.button;
        if (control) choices.push(option(control));
      }
      return {id:"paused", owner:held, text:[held.textContent,error].filter(Boolean).join(" "), choices,
        buttonOnly:choices.map(([name])=>name)};
    }
    const checks = element("#checks");
    let allowance:Prompt|undefined;
    if (checks.querySelector("button")) {
      const actions = Array.from(checks.querySelectorAll("button")).filter(button => !button.disabled && !button.hidden);
      const detail = checks.querySelector(".allowance-change")?.textContent;
      const extend = checks.querySelector<HTMLButtonElement>(".extend-investigation");
      const grant = "Allow extra investigation and continue";
      const choices = actions.map(button => {
        const choice = option(button);
        if (detail && button === extend) choice[0] = grant;
        return choice;
      });
      allowance={id:"limit", owner:extend ?? actions[0], text:detail || "Review the remaining search limit and choose how to continue.",
        buttonOnly:detail ? [grant] : [], choices};
      // Viewing partial results leaves the live allowance controls available
      // on the results page, without blocking a separately authorized review.
      if (!guided || checks.dataset.viewing!=="true" || !resultReady()) return allowance;
    }
    const siteStep = guided ? connectionPrompt(access) : undefined;
    if (siteStep && error) siteStep.notice = error;
    if (siteStep && siteStep.id === "waiting") return siteStep;
    const pending = access.querySelector<HTMLButtonElement>(".cancel-connection");
    if (pending) return { id:"waiting", owner:pending, text:pending.parentElement!.firstChild?.textContent || "Complete the connection in the site window.",
      choices:[[pending.textContent!, () => click(pending)]] };
    const controls = Array.from(access.querySelectorAll("button"));
    const resume = controls.find(button => binding(button)?.key === "resume");
    if (resume && binding(resume)?.paused) {
      const end = controls.find(button => binding(button)?.key === "end");
      const choices: Option[] = [option(resume)];
      for(const button of controls) if(binding(button)?.key.startsWith("renewPhoto:")) choices.push(option(button));
      if (end) choices.push(option(end));
      return {id:"paused", owner:resume, text:["The investigation is paused. Requests already sent may still incur charges.",guided ? summaryText() : "",
        "Resume uses your remaining allowance and permissions."].filter(Boolean).join("\n"),choices};
    }
    const scans = Array.from(access.querySelectorAll<HTMLButtonElement>(".restart-list:enabled"));
    if (scans.length && !(guided && resultReady())) {
      const choices = scans.map(option);
      return {id:"restart-list", owner:scans[0], text:scans.map(b=>b.previousElementSibling?.textContent).join(" "),
        choices, buttonOnly:choices.map(([label])=>label)};
    }
    if (siteStep) return siteStep;
    const connect = !access.hasAttribute("data-single-site") && access.querySelector<HTMLButtonElement>(".connect-site:enabled");
    if (connect) {
      const line = connect.closest("p")!;
      const compare = line.querySelector<HTMLInputElement>('input[type="checkbox"]');
      const label = connect.textContent!;
      const choices: Option[] = [[label, () => click(connect)]];
      if (compare) choices.push([compare.checked ? "Exclude images" : "Include images", () => click(compare)]);
      const single = access.querySelector<HTMLButtonElement>("button.use-one");
      if (single) choices.push([single.textContent!, () => click(single)]);
      return {
        owner:connect, id:"connect-"+connect.dataset.site+"-"+connect.dataset.connection+"-"+compare?.checked,
        connection:connect.dataset.connection==="renew"?"renew":"new",
        text: [error, guided ? (connect.dataset.connection==="renew" ?
          "Access ended. "+label+" to continue. "+Array.from(line.childNodes).slice(1).filter(n=>n.nodeType===3).map(n=>n.textContent).join(" ")+"\n"+summaryText() :
          "I need permission to check this site’s public posts.") : line.firstChild?.textContent, compare ? (compare.checked ? "Image comparison included." : "Image comparison off.") : ""].filter(Boolean).join(" "),
        choices,
      };
    }
    for (const control of Array.from(access.querySelectorAll<HTMLInputElement>("[data-prepare-site]"))) {
      const key = control.dataset.prepareSite!;
      if (control.disabled || control.checked || skipped.has(key) || (guided && key!==requested)) continue;
      const reopen = guided && access.querySelector<HTMLButtonElement>('[data-draft-window="'+key+'"]');
      if (reopen) return {id:"reopen-"+key,text:reopen.disabled?"Waiting for the site to verify your original account…":
        "Open the site again for private previews and approval. Keep this window open until you are done. Your search will not run again.",
        choices:[...(reopen.disabled ? [] : [option(reopen)]),["Not now",cancel]]};
      return { id:"prepare-"+key, owner:control, text:guided ? "May I prepare reports for "+(key==="SOCIAL"?"Weave":"Frame")+" only? This allows previews, forms and temporary request numbers. You can withdraw preparation or update account exceptions separately. Your AI provider receives the service, eligible report categories, form IDs, category preference and the kinds of evidence you confirmed for this post. Your original statement, name and photos stay out of the draft request. For model-assisted review it may use public post excerpts, which may include names, to choose and write questions. With your investigation permission, it may also review a public bio with the claimed name masked. Charges may apply. Each report requires your approval before sending." : control.closest("label")!.textContent!.trim(),
        choices:[["Allow drafts", () => {
            if (control.checked || skipped.has(key)) return false;
            if (!guided) return click(control);
            if (!stateAtPrompt || stateAtPrompt.allowed || !live(stateAtPrompt) ||
                preparation(stateAtPrompt.site)!==control || !canRequest(stateAtPrompt.site)) return false;
            stateAtPrompt.allowed=true;
            if (!click(control) || !live(stateAtPrompt)) { cancel(); return false; }
            applyPending(stateAtPrompt);
            return true;
          }],
          ["Not now", () => { if(guided) cancel(); else skipped.add(key); }]] };
    }
    for (const box of Array.from(photos.querySelectorAll<HTMLElement>('fieldset[data-phase="choose"]'))) {
      const file = box.querySelector<HTMLInputElement>('input[type="file"]')!;
      const allow = box.querySelector<HTMLButtonElement>(".confirm-photos")!;
      const skip = box.querySelector<HTMLButtonElement>("[data-skip]")!;
      if (file.disabled) continue;
      const count = file.files?.length ?? 0;
      const face = file.multiple;
      const choices: Option[] = [];
      const apply = box.querySelector<HTMLInputElement>('[name="copyStatement"]');
      if (apply && !apply.disabled && count === 1) choices.push([apply.checked ? "Do not apply my statement" : "Apply my statement to exact copies", () => click(apply)]);
      choices.push([skip.textContent!, () => click(skip)]);
      const ready = !allow.disabled && (face ? count >= 2 : count === 1);
      if (ready) choices.unshift(option(allow));
      const files = count + " selected.";
      if (guided && count) choices.push(["Clear selection",()=>{
        if (!file.isConnected || file.disabled) return false;
        file.value="";file.dispatchEvent(new Event("change",{bubbles:true}));
      }]);
      const status = box.querySelector('[role="status"]')?.textContent;
      const notice = guided && box.dataset.notice==="expired" ?
        "Your previous photo permission ended. Check site access, then select your photos and confirm comparison again." : status;
      return {id:file.id + count, owner:file, file, choices, offerUpload:box.dataset.notice==="initial",
        buttonOnly:ready ? [allow.textContent!] : [],
        text:[face ? "Attach at least two different face photos using + below. Use photos of yourself, one person per photo. + replaces your selection. Drop photos here to add more." :
          "Attach one shared copy using + below or drop it here. A new selection replaces it.", box.dataset.targets,
          "Up to 10 MiB each and 40 MiB total. Files stay on this device for this search. Desk may download public models.",
          face ? "The first download is about 239 MiB (286 MiB unpacked) and may take several minutes. This browser can reuse saved parts after an interruption." : "",
          face ? faceRisk : "On-device comparison can miss copies or find similar images. A match cannot prove harm or authorize a report.",
          notice?.includes(files) ? "" : files, apply && !apply.disabled && count === 1 ? apply.closest("label")!.textContent!.trim() + (apply.checked ? " Selected." : " Not selected.") : "", notice && notice !== "Waiting for reference material." ? notice : ""].filter(Boolean).join(" ")};
    }
    const reading = photos.querySelector('fieldset[data-phase="reading"]');
    if (reading) {
      const cancel=Array.from(reading.querySelectorAll("button")).find(b=>b.dataset.cancelCheck && !b.hidden);
      return {...state("Preparing photos on this device…"), owner:cancel ?? reading,
        progressText:reading.querySelector('[role="status"]')?.textContent || undefined, choices:cancel?[option(cancel)]:[]};
    }
    if (guided && resultReady() && !requested) {
      const choices:Option[]=[];
      if (canReviewMatches()) choices.push(["Review possible matches",()=>false]);
      choices.push(["View investigation",()=>false]);
      for(const scan of scans) choices.push(option(scan));
      choices.push(...allowance?.choices ?? []);
      const notice=[error,...scans.map(b=>b.previousElementSibling?.textContent),allowance?.text].filter(Boolean).join(" ");
      return {id:"matches",text:summaryText(),choices,owner:allowance?.owner,
        buttonOnly:[...scans.map(b=>b.textContent!),...allowance?.buttonOnly ?? []],...(notice && {notice})};
    }
    const reviewCard=requested && drafts.querySelector('article[data-target][data-site="'+requested+'"]');
    if (guided && requested && stateAtPrompt?.allowed) {
      const review = Array.from(access.querySelectorAll<HTMLButtonElement>("button")).filter(b=>
        !!b.dataset.concern);
      if (review.length && !reviewCard && matchSite(requested) && review.every(b=>b.disabled))
        return state("Finishing the current review before checking the next concern…");
      if (stateAtPrompt.concern && matchSite(requested) && review.length) {
        // A reopened window can redraw the action after permission was granted.
        queueMicrotask(()=>applyPending(stateAtPrompt));
        return state("Checking the selected concern…");
      }
      if (review.length && matchSite(requested) && !reviewCard) {
        // A site redraw may replace the action without changing its label.
        return {id:"concern",owner:review[0],text:"Which concern should I review on "+(requested==="SOCIAL"?"Weave":"Frame")+"? A resemblance alone does not establish harm.",
          choices:review.map(b=>[b.textContent!,()=>applyConcern(stateAtPrompt,b)])};
      }
    }
    if (!drafts.hidden) {
      const answers = drafts.querySelector<HTMLFormElement>(":scope > form");
      const fields = answers ? Array.from(answers.querySelectorAll<HTMLInputElement | HTMLSelectElement>("input,select")) : [];
      const pendingFields = fields.filter(item => !deferred.has(keyFor(item)));
      const extras: Option[] = guided ? [] : Array.from(drafts.querySelectorAll<HTMLButtonElement>(".prepare-report:enabled"),
        button => [button.textContent!, () => click(button)] as Option);
      const reopen = drafts.querySelector<HTMLButtonElement>("[data-reopen-posts]:enabled");
      if (reopen) extras.push([reopen.textContent!,()=>click(reopen),"revisit"]);
      if (fields.length > pendingFields.length) extras.push(["Review held questions", () => deferred.clear(),"revisit"]);
      if (answers && pendingFields.length) {
        const control = pendingFields.find(item => !item.value);
        if (!control) {
          const choices: Option[] = [["Check my answers",()=>{
            if (!answers.isConnected) return false;
            answers.requestSubmit();
          }],
            ["Leave on hold",()=>{ for (const field of fields) deferred.add(keyFor(field)); },"hold"], ...extras];
          return {id:"answers",owner:answers,text:"Check these private answers and prepare drafts? No report will be sent.", choices};
        }
        const select = control instanceof HTMLSelectElement;
        const options = select ? Array.from(control.options).filter(item=>item.value && !item.disabled) : [];
        const available = () => control.isConnected && !control.disabled && !control.value && !deferred.has(keyFor(control));
        const choices: Option[] = options.map(o=>[o.text,()=>{
          if (!available() || o.disabled) return false;
          control.value = o.value;
        }]);
        choices.push(["Leave on hold",()=>{deferred.add(keyFor(control));},"hold"], ...extras);
        const text = control.closest("label")?.firstChild?.textContent || "Please confirm these details.";
        return {owner:control,id:"answer-"+control.name+"-"+text,text,choices,reply:(raw,confirmed)=>{
          if (!available()) return false;
          const value = select ? options.find(o => o.value === raw)?.value : draftText(control.name,raw,confirmed);
          if (!value) return false;
          control.value = value;
          if (control.name==="change" && control instanceof HTMLInputElement) confirmChange(control);
          return true;
        }};
      }
      const row = drafts.querySelector<HTMLElement>(requested ? 'article[data-site="'+requested+'"]:has([name=postChange])' : "article[data-target]:has([name=postChange])");
      // A previous receipt is not the task for another site's active review.
      const requests = Array.from(drafts.querySelectorAll<HTMLElement>("[data-request]"))
        .filter(item=>!requested || item.dataset.receiptSite===requested)
        .map(item=>[item.dataset.receiptSite,item.dataset.request]);
      const delivery = requests.length ? JSON.stringify(requests) : "";
      const receipt = "Check the original request below. Do not send it again.";
      const approval = pendingApproval(drafts, requested);
      const hasReview = row || approval || reviewCard;
      if (delivery && (!hasReview || reviewedReceipt !== delivery)) {
        if (hasReview) extras.unshift(["Continue review", () => { reviewedReceipt = delivery; }]);
        return {id:"delivery",text:guidance || receipt,choices:extras};
      }
      if (delivery) extras.unshift(["View delivery status", () => { reviewedReceipt = ""; }]);
      if (approval) return {id:"approval",choices:extras,text:"Waiting for your approval. Review the destination and details below. Only the button on that report can send it."};
      if (row) {
        const field = row.querySelector<HTMLTextAreaElement>('[name="postChange"]')!;
        const button = field.form!.querySelector("button")!;
        const hold = field.form!.querySelector<HTMLButtonElement>("[data-hold-post]")!;
        const question = postQuestions.get(field);
        if (!question || button.disabled || hold.disabled || !question.current()) return state("Checking the current post…");
        const id = "change-"+row.dataset.target;
        const proposal = question.proposal;
        const model = access.querySelector<HTMLButtonElement>(".group-model:enabled");
        if (model && proposal) extras.push(option(model));
        return { id, owner:field, postQuestion:question.postQuestion, text:row.querySelector("strong")!.textContent + " · " + question.text +
            (model && proposal ? " " + model.previousElementSibling?.textContent : ""),
          links:Array.from(row.querySelectorAll("a")).slice(0,1),
          choices:[[hold.textContent!,()=>click(hold),"hold"], ...extras],
          proposal:proposal && { facts:proposal.facts,
            refocus:goal=>field.isConnected && !field.value && !button.disabled &&
              question.current() && prompt().id===id && !!proposal.refocus?.(goal),
            // A background priority suggestion must not move the current target
            // while a visitor is composing. Explicit refocus is separately confirmed.
            apply:ref =>
            field.isConnected && !field.value && !button.disabled && !document.querySelector<HTMLTextAreaElement>("#chat-message")?.value &&
            question.current() && prompt().id === id && proposal.apply(ref) },
          reply:(raw,confirmed) => {
            if (!field.isConnected || field.disabled || button.disabled || !button.isConnected || button.hidden || !question.current()) return false;
            const change = draftText("change",raw,confirmed);
            if (!change) return false;
            field.value = change;
            return click(button);
          }};
      }
      const reviewModel = access.querySelector<HTMLButtonElement>(".group-model:enabled");
      if (reviewModel) return {id:"plan",text:reviewModel.previousElementSibling?.textContent ?? "",
        choices:[option(reviewModel), ...extras]};
      if (reviewCard && requested) return {id:"progress",text:"Review the remaining posts on "+label(requested)+" below.",choices:extras};
      if (extras.length) return {id:"progress",text:guidance || "You can return to a held step.",choices:extras};
    }
    if (resume) return {id:"resume",text:error || guidance || "Continue with the permissions already granted?",
      choices:[option(resume)]};
    return state(error || guidance || element("#investigation-status").textContent || "Check the case details for the current search and permissions.");
  }
  const get = (): Prompt => {
    const step = prompt();
    const direct = step.reply;
    const choices = step.choices ??= [];
    const append = (action: Option) => {
      if (!choices.some(([label,,key]) => action[2] ? key === action[2] : label === action[0])) choices.push(action);
    };
    if (!access.querySelector(".working") && !element("#checks").querySelector("button")) {
      for (const key of skipped) {
        const held = access.querySelector<HTMLInputElement>('[data-prepare-site="' + key + '"]:not(:checked)');
        if (held) append(["Review " + (key === "SOCIAL" ? "Weave" : "Frame") + " preparation", () => skipped.delete(key)]);
      }
      for (const button of Array.from(photos.querySelectorAll<HTMLButtonElement>('fieldset[data-phase="skipped"] [data-skip]'))) {
        if (!button.hidden && !button.disabled) append(option(button));
      }
      if (!guided || step.id==="progress" || step.id==="paused") for (const button of Array.from(access.querySelectorAll("button"))) {
        if (binding(button)?.key === "resume" || binding(button)?.key === "end")
          append(option(button));
      }
    }
    if(guided && step.file) {
      for(const button of Array.from(access.querySelectorAll("button")))
        if(binding(button)?.key.startsWith("renewPhoto:")) append(option(button));
    }
    if(guided && resultReady()) {
      if(step.id==="matches") {
        for(const button of Array.from(access.querySelectorAll("button"))) {
          const code=binding(button)?.key;
          if(code==="resume" || code?.startsWith("renewPhoto:")) append(option(button));
        }
        for(const choice of reviewChoices()) append(choice);
      }
      if (["matches","concern","delivery","approval","progress","answers","plan"].includes(step.id) ||
          /^(change|answer|prepare)-/.test(step.id)) {
        for (const [site,previous] of queue) {
          if(!samePermission(previous)) {queue.delete(site);continue;}
          const version=matchVersion(site);
          let entry=previous;
          if(version!==previous.version) {
            if(!previous.allowed) {queue.delete(site);continue;}
            // The site grant survives a rescan. Replace the navigation handle,
            // never the earlier concern, confirmation or post selection.
            entry={site,signal:previous.signal,allowed:true,version};
            queue.set(site,entry);
          }
          if(entry.allowed && !matchSite(site) && !drafts.querySelector('article[data-site="'+site+'"]')) continue;
          if(requestState===entry) continue;
          append(["Continue review on "+label(site),()=>{
            if(queue.get(site)!==entry || !valid(entry) || !resultReady()) return false;
            activate(entry);
            if(entry.allowed) drafts.dispatchEvent?.(new Event("review-focus"));
            return true;
          }]);
        }
        if(requestState && step.id!=="matches") append(["Back to investigation results",()=>{if(requestState) requestState.concern=undefined;activate(undefined);}]);
      }
    }
    step.reply = (raw,confirmed) => {
      const value = raw.trim();
      const actual = prompt();
      if (!value || step.buttonOnly?.includes(value) || actual.id !== step.id || actual.owner !== step.owner) return false;
      if (confirmed!==undefined) return direct?.(value,confirmed) ?? false;
      const exact = choices.filter(([label]) => label === value);
      if (!exact.length) return direct?.(value) ?? false;
      if (exact.length !== 1) return false;
      const run: () => unknown = exact[0][1];
      return run() !== false;
    };
    return step;
  };
  return Object.assign(get, {canRequest, request, reviewChoices});
}
