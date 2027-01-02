import { searchFrom, type Search, editFrom, compoundEdit, scopes, type Edit, type Turn } from "../turn.ts";
import { procedureRule, questionPlan, type IntakeQuestion } from "../procedure.ts";
import { isHarmType, isPlainRecord, type HarmType } from "../../eligibility/check-eligibility.ts";
import { exact } from "../../../platform/common.ts";
import { safeReply } from "../reply-safety.ts";
import { reviewSummary } from "../review-request.ts";
import { chatLink, reasonPlan, suggestedTypes, type ReasonPlan } from "../suggestions.ts";
import { handleChat } from "../handle-chat.ts";
import type { ChatStore, ChatTopic, ProgressDisplay } from "../types.ts";
import { turnLimits } from "./consultation.ts";
import { modelCaller } from "./call-model.ts";
import { showCallFailure, showState } from "./show-state.ts";

/** Puts a stop up and says the message was not taken. */
function refuse(store: ChatStore, result: { state: unknown; code?: unknown }): false {
  showState(store, result);
  return false;
}

function markChatStop(store: ChatStore) {
  const notice = store.view.error;
  if (notice?.display === "STOP" && !notice.code) notice.inChat = true;
}

/** The latest successful topic classification and site mentions. Discard all
 * raw text, including model prose, handles, link paths and query parameters. */
function followUp(previous: readonly ChatTopic[], message: string, types?: HarmType[], mentioned?: unknown): ChatTopic[] {
  const topics = new Set<ChatTopic>(types?.map(t => t === "NCII" ? "INTIMATE" : t) ??
    previous.filter(t => t === "SYNTHETIC" || t === "IMPERSONATION" || t === "INTIMATE"));
  const sites = new Set<ChatTopic>();
  for (const word of message.split(/\s+/)) {
    if (word.includes("://")) {
      const address = chatLink(word);
      if ("clue" in address) {
        sites.add(address.site === "SOCIAL" ? "Weave" : "Frame");
        sites.add("post link");
      }
    }
  }
  if (Array.isArray(mentioned)) for (const name of mentioned)
    if (name === "Weave" || name === "Frame") sites.add(name);
  if (!sites.size) for (const t of previous) {
    if (t === "Weave" || t === "Frame" || t === "post link") sites.add(t);
  }
  return [...topics, ...sites, ...previous.filter(t => t.startsWith("method:"))];
}

// Only advance labels derived from this provider's public exchange. Never
// rebuild them from private form fields, including after switching models.
function revisedTopics(previous: readonly ChatTopic[], edit: Edit): ChatTopic[] {
  const topics = new Set(previous);
  const [kind, first, second] = edit.split(":");
  const label = (value:string) => value === "NCII" ? "INTIMATE" :
    value === "SYNTHETIC" || value === "IMPERSONATION" ? value : undefined;
  const from = label(first), to = label(second);
  if (first==="Weave" || first==="Frame") {
    if (kind==="exclude") topics.delete(first);
    if (kind==="include") topics.add(first);
  }
  if (kind === "add" && from) topics.add(from);
  if (kind === "replace" && from && to) {
    topics.delete(from);
    topics.add(to);
  }
  const scope = scopes.find(row => row.code === edit);
  const site = scope?.site ?? (kind === "sites" ? first : undefined);
  if (site && site !== "review") {
    topics.delete("Weave");
    topics.delete("Frame");
    if (site === "Weave" || site === "both") topics.add("Weave");
    if (site === "Frame" || site === "both") topics.add("Frame");
  }
  const method = scope?.method ?? (kind === "method" ? first : undefined);
  if (method || site === "none") {
    for (const topic of topics) if (topic.startsWith("method:")) topics.delete(topic);
    if (method === "face" || method === "copy" || method === "both" || method === "none")
      topics.add(`method:${method}`);
  }
  return [...topics];
}

// Replace only an existing preference. Do not infer priorities from new
// selections or the device's eligibility checks.
function revisedPriority(plan: ReasonPlan, edit: Edit): ReasonPlan {
  const [action, from, to] = edit.split(":");
  if (action !== "replace" || !isHarmType(from) || !isHarmType(to) || !plan.order.includes(from)) return plan;
  const replace = (values: HarmType[]) => [...new Set(values.map(type => type === from ? to : type))];
  return {
    order: replace(plan.order),
    byService: Object.fromEntries(Object.entries(plan.byService).map(([service, values]) => [service, replace(values)])),
  };
}

export async function send(store: ChatStore, message: string, suggest?: (types: HarmType[], search?: Search, questions?: IntakeQuestion[], prompt?: unknown, proposedName?: string) => void, request?: Turn, accepted?: () => void, onStage?: (stage: "Intake" | "Planner") => void): Promise<boolean> {
  const procedure = request?.step;
  if (request !== undefined && (!procedure || !procedureRule(procedure) ||
      request.confirmedMessage !== message || !request.current())) return false;
  store.view.error = null;
  const output = handleChat({ public: true, start: true, message });
  if (!("agent" in output)) return refuse(store, { state: "STOP" });
  if (store.pending || store.saving || store.view.model?.ready === false || (store.settings && !store.route)) {
    return refuse(store, { state: "SETUP" });
  }
  const { epoch, changes } = store;
  // Even an error from a stale call must not overwrite the current screen.
  const dropped = () => store.epoch !== epoch || store.changes !== changes;
  const call = new AbortController();
  store.calls.add(call);
  const turn = store.consultations.begin(call.signal);
  // One deadline for the entire consultation turn, including tool use and delegation.
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<undefined>(resolve => {
    timer = setTimeout(() => {
      if (!dropped() && !call.signal.aborted) store.deps.onModelFailure?.({ kind: "TIMEOUT", attempted: turn.attempted() });
      resolve(undefined);
      call.abort();
    }, turnLimits.seconds * 1000);
  });
  try {
    accepted?.();
    if (dropped() || call.signal.aborted) return false;
    // A copy: what R05 does to it does not reach the next call.
    const modelRoute = store.route && { ...store.route };
    const consultation = (!!suggest || !!procedure) && (modelRoute?.route === "BYOK" || modelRoute?.route === "LOCAL");
    const topics = consultation ? store.topics : undefined;
    let denied = false;
    const previous = store.reviewRequest;
    let selection: ChatStore["reviewRequest"];
    let canSaveCriteria=false;
    let proposedName: string | undefined;
    let progress: ProgressDisplay | undefined;
    let rejectedAction: "priority" | undefined;
    let invalidStage: "Intake" | "Planner" | undefined;
    const result = await Promise.race([deadline, store.deps.runAgent({ ...output, message }, { signal: call.signal,
      ...(consultation && {activeReview:previous, onNameProposal:(value:string) => { proposedName = value; },
        onReviewSelection: (selected: NonNullable<ChatStore["reviewRequest"]>, criteriaOnly=false) => {
          selection=selected;
          canSaveCriteria=criteriaOnly && !!previous?.length && selected.includes(message);
        }}),
      canConfirmDraft: !!request?.offerDraft,
      onProgressDisplay: display => { progress = display; },
      onStage: stage => { if (!dropped() && !call.signal.aborted) onStage?.(stage); },
      onDelegationDenied: () => { denied=true; },
      onInvalidReply: (stage, action) => { invalidStage = stage; rejectedAction = action; },
      ...(procedure && { procedure, answers:request?.answers, options: request?.options, result: request?.result, receiptConfirmed:request?.receiptConfirmed }),
      ...(procedure==="change" && request?.postQuestion && {postQuestion:request.postQuestion}),
      ...(topics?.length && { topics: [...topics] }),
      checkStep: turn.check, callModel: modelCaller(store, call, turn), ...(modelRoute && { modelRoute }) })]);
    if (dropped() || previous !== store.reviewRequest) return false;
    const blocked = turn.blocked();
    if (request?.current() === false) {
      // A redraw or normal completion can retire this run’s initial snapshot.
      // Only a standalone explanation or a fresh, device-rendered answer
      // can survive. No accept/apply, selection or offer is consumed.
      if (procedure !== "progress" || !consultation || blocked || call.signal.aborted ||
          denied || invalidStage || selection !== undefined || proposedName !== undefined ||
          !progress || result !== progress.result || !exact(result,["reply"])) return false;
      const latest=request.progressSummary?.();
      if (!latest) return false;
      const reply=progress.render ? progress.render(latest) : result.reply;
      if (!safeReply(reply)) return false;
      const shown = handleChat({public:true,reply});
      if (!("display" in shown) || typeof shown.display !== "string") return false;
      store.view.replies.push(shown.display);
      return true;
    }
    if (blocked) return refuse(store, blocked);
    if (!isPlainRecord(result)) return refuse(store, { state: "STOP" });
    const { reply, state, code } = result;
    if (state === "STOP" && denied) return refuse(store,{state:"DELEGATION_DENIED"});
    if (state === "STOP" && invalidStage) {
      showState(store, { state: invalidStage === "Intake" ? "INTAKE_FAILED" : "PLANNER_FAILED", action:rejectedAction });
      return false;
    }
    if (state !== undefined) return refuse(store, { state, code });
    const shown = handleChat({ public: true, reply });
    if (!("display" in shown) || typeof shown.display !== "string") return refuse(store, { state: "STOP" });
    const combined = compoundEdit(result, procedure, request?.options, request?.answers);
    if ("answer" in result && "edit" in result && (!combined || selection !== undefined || !request?.accept))
      return refuse(store,{state:"PLANNER_FAILED"});
    // Bind a chat answer to the still-current prompt before showing success.
    if (request?.accept && !request.accept(proposedName === undefined ? result : {...result, proposedName})) return refuse(store,{state:"PLANNER_FAILED"});
    if ("reviewSites" in result) {
      const sites=result.reviewSites;
      if (!request?.offerReview || !Array.isArray(sites) ||
          new Set(sites).size!==sites.length || !sites.every(site=>site==="Weave" || site==="Frame") ||
          Object.keys(result).some(key=>key!=="reply" && key!=="reviewSites"))
        return refuse(store,{state:"PLANNER_FAILED"});
      let open=true;
      // Saving just the revised criteria and accepting site navigation
      // share a one-shot commit. Only the latter starts a site review.
      request.offerReview(Object.freeze([...sites]),()=>{
        if (!open || dropped() || !request.current() || previous!==store.reviewRequest) return false;
        open=false;
        if (selection) store.reviewRequest=selection.length ? selection : undefined;
        delete store.view.goal;
        return true;
      },canSaveCriteria);
      // Make a format/label filter visible before either confirmation.
      const criteria=selection && reviewSummary(selection,previous);
      const offer=canSaveCriteria ?
        "You can save just the new review criteria or choose a site to review. Saving criteria starts no draft." : shown.display;
      store.view.replies.push(criteria ? criteria+" "+offer : offer);
      return true;
    }
    if ("draftOffer" in result) {
      const code = editFrom({reply,edit:result.draftOffer},request?.options);
      if (!request?.offerDraft || procedure!=="matches" || !code?.startsWith("draft:") ||
          "edit" in result || "answer" in result) return refuse(store,{state:"PLANNER_FAILED"});
      let open = true;
      request.offerDraft(code, () => {
        if (!open || dropped() || !request.current() || previous!==store.reviewRequest) return false;
        open = false;
        if (request.apply(code) === false || dropped()) return false;
        if (selection) store.reviewRequest = selection.length ? selection : undefined;
        delete store.view.goal;
        return true;
      });
      store.view.replies.push(shown.display);
      return true;
    }
    // The proposal still needs confirmation. A legacy answer's accompanying
    // prose may claim success or ask a future question prematurely.
    const proposed = request?.accept && !combined && "answer" in result && result.answer!=="verbatim";
    let display = shown.display;
    if (proposed) {
      const info=handleChat({public:true,reply:result.consultation});
      display = "display" in info && typeof info.display==="string"
        ? info.display : "Please confirm or change the proposed answer below.";
    }
    // A refocus proposal must survive the existing visitor confirmation.
    let readyToCommit = false;
    const commit = () => {
      if (!readyToCommit || dropped() || store.reviewRequest !== previous || !selection) return false;
      readyToCommit = false;
      store.reviewRequest = selection.length ? selection : undefined;
      return true;
    };
    const edit = combined ?? (request && editFrom(result, request.options));
    if (request && edit) {
      const applied = request.apply(edit, edit==="refocus" && selection ? commit : undefined);
      if (dropped()) return false;
      // The UI can decline an edit or ask the visitor for clarification.
      // Keep its controls and do not present the model's claim as a result.
      if (applied === false) {
        store.view.replies.push("The change was not applied. Check the current options.");
        return true;
      }
      if (consultation) {
        store.topics = revisedTopics(topics ?? [], edit);
        if (store.view.priority) store.view.priority = revisedPriority(store.view.priority, edit);
        if (edit.startsWith("draft:")) delete store.view.goal;
      }
    }
    store.view.replies.push(display);
    readyToCommit = true;
    if (selection && edit!=="refocus") commit();
    if (suggest && !procedure && result.kind !== "explanation") {
      const {sites,preference,search,questions,goal,prompt,...suggestion} = result;
      if (goal==="investigate" || goal==="prepare") store.view.goal = goal;
      const intent = searchFrom(search);
      const types = suggestedTypes(suggestion);
      if (types) store.view.priority = reasonPlan(types,preference);
      if (consultation) {
        const next = followUp(topics ?? [], message, types, sites);
        store.topics = intent ? revisedTopics(next, intent) : next;
      }
      const plan = questionPlan(questions) ? questions : undefined;
      const hasLink = message.split(/\s+/u).some(token => "clue" in chatLink(token));
      if (types || intent || hasLink || (search === undefined && plan?.length)) {
        if (proposedName !== undefined && types?.includes("IMPERSONATION"))
          suggest(types, intent, plan, prompt, proposedName);
        else if (prompt !== undefined && plan?.length) suggest(types ?? [], intent, plan, prompt);
        else suggest(types ?? [], intent, plan);
      }
    }
    return true;
  } catch {
    if (!dropped()) showCallFailure(store);
    return false;
  } finally {
    // A later lookup can clear the provider failure without clearing this
    // turn's STOP. Only accepted messages have a bubble for the notice.
    if (accepted && !dropped()) markChatStop(store);
    clearTimeout(timer);
    store.calls.delete(call);
  }
}
