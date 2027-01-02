import { intakeEnvelope, visitorEnvelope, offeredLabel, resultEnvelope } from "./response.ts";
import { plainReply } from "./reply-safety.ts";
import { initialChoices, readPlan, safeReply } from "./conversation-plan.ts";
import { searches, searchFrom, allowed, editFrom, compoundEdit } from "./turn.ts";
import { fixedQuestions, procedureRule, questionPlan, type Procedure } from "./procedure.ts";
import { exact, text, record } from "../../platform/common.ts";
import type { DeskNetwork } from "../executor/desk-network.ts";
import { reasonPlan, suggestedTypes } from "./suggestions.ts";
import { reviewMode as validMode, reviewSummary, selectReview, type ReviewMode } from "./review-request.ts";
import { proposal } from "./case-model.ts";
import type { RunAgent } from "./types.ts";
import { deskOptions } from "../../runtime/public/desk-options.ts";
import { bases, otariFixedModel } from "../../runtime/router/model-profiles.ts";

import { INTAKE_INSTRUCTIONS, INTAKE_OPERATIONS } from "./intake-definition.ts";
export { INTAKE_INSTRUCTIONS };
import { currentReviewOrder, displayDiscussion, reviewOffer, reviewTurn, resultContext, resultStep } from "./review-turn.ts";

/** Standalone HTTP chat has no verified network. */
const NOT_CONNECTED = "No planner or tool is connected to this chat yet. Do not claim to have looked anything up. If the request needs a lookup, say the visitor can start a case on this page.";

export const runAgent: RunAgent = ({ message }, { callModel }) => callModel([
  { role: "system", content: `${INTAKE_INSTRUCTIONS}\n${INTAKE_OPERATIONS.preview}\n${NOT_CONNECTED}` },
  { role: "user", content: message },
]);

/** Site reads require the other, scope-bound entry point. */
function publicChoice(raw: string, allowText: boolean) {
  // Only public display text may fall back to plain prose. Never reinterpret a
  // malformed object or any case-model output as a delegation or tool request.
  const value = raw.trim();
  try { return proposal(value); }
  catch {
    if (allowText && text(value, Infinity) && !/[{}]|\x60{3}|~{3}/.test(value)) return { reply: value };
    return undefined;
  }
}

// Older delegation context is discarded. Only a separate intent hint is
// exposed to Planner as untrusted data, never as an instruction or a grant.
function plannerTurn(choice: unknown) {
  if (exact(choice, ["delegate","intent","reviewMode"])) return choice.delegate==="Planner" &&
    text(choice.intent,Infinity) && validMode(choice.reviewMode);
  if (exact(choice, ["delegate","intent"])) return choice.delegate==="Planner" && text(choice.intent,Infinity);
  if (exact(choice, ["delegate"])) return choice.delegate === "Planner";
  if (!(exact(choice, ["delegate","context"]) ||
      (exact(choice, ["delegate","intent","context"]) && text(choice.intent,Infinity))) ||
      choice.delegate !== "Planner") return false;
  const data = choice.context;
  if (typeof data === "string") return text(data, Infinity);
  if (!data || typeof data !== "object" || Array.isArray(data)) return false;
  const pending: object[] = [data];
  while (pending.length) {
    for (const [key, item] of Object.entries(pending.pop()!)) {
      if (/^(?:delegate|action|args|reply|tools?|tool_calls?|function_call|instructions|role|grants?|permissions?|__proto__|constructor)$/i.test(key)) return false;
      if (item && typeof item === "object") pending.push(item);
    }
  }
  return true;
}

// The original message in these steps may be a personal answer even if
// Planner omitted the answer key. Never retain it as a new review request.
const personalQuestions = new Set<Procedure>([
  "subject","region","intimate","self","identity","operator","unauthorized","captureOther",
  "private","ageAtCreation","consent","medium","description","timeRange","answers","accounts","capture",
]);

type Services = ReturnType<NonNullable<DeskNetwork["publicOptions"]>>["supported"];
/** The public tool is local. Pass only verified site and service names to
 * Planner, never free text, the provider's tool call ID or other case data. */
function supportedSites(sites: Services) {
  return sites.flatMap(({ name, services }) => {
    const allowed = name === "Frame" ? ["VIDEO"] : name === "Weave" ? ["PHOTO", "PROFILE"] : [];
    const valid = allowed.filter(item => services.some(service => service === item));
    return valid.length ? [{ name, services: valid }] : [];
  });
}

export function publicAgent(network: DeskNetwork): RunAgent {
  return async ({ message }, { callModel, signal, modelRoute, topics, procedure, options, result, receiptConfirmed, answers, postQuestion, checkStep, activeReview = [], onNameProposal, onReviewSelection, onProgressDisplay, onDelegationDenied, onInvalidReply, onStage, canConfirmDraft }) => {
    // Only a closed action label may accompany a rejected reply. Never
    // display rejected prose or infer an action from the visitor's text.
    let rejectedAction: "priority" | undefined;
    let support: ReturnType<typeof supportedSites> | undefined;
    const stop = { state: "STOP", calls: 0 };
    if (signal.aborted) return stop;
    // An exact, currently offered label can only stage a reversible answer.
    // The UI checks the live question and still requires explicit confirmation.
    const fixed = !network.preview && (procedure==="subject" || procedure==="region" || procedure==="intimate")
      ? procedure : undefined;
    if (fixed) {
      const answer=offeredLabel(message,answers ?? []);
      if (answer==="Yes" || answer==="No") return {reply:"Please confirm your answer to the current question.",answer};
    }
    // The alteration field needs a description. A bare acknowledgement
    // cannot fill it or grant access, no matter how the question was phrased.
    // Keep any explanation, correction or other request on the normal path.
    if (!network.preview && procedure==="change" &&
        /^(?:yes|no|ok|okay|yeah|nope|네|예|응|아니요|아니|ㅇㅇ)[.!,。！]*$/iu.test(message.trim()))
      return {reply:"Nothing was confirmed. What, if anything, was changed in this version without your permission? If you’re unsure, leave it on hold."};
    const currentQuestion = !network.preview && procedure==="change" &&
      safeReply(postQuestion) && postQuestion.length<=320 ? postQuestion : undefined;
    // Only constant labels can reach the system prompt. This is a hint for
    // resolving a brief follow-up, never a statement, lookup scope or grant.
    const rule = procedure && procedureRule(procedure);
    // A receipt can outlive the lookup. Neither agent needs a request ID,
    // receipt ID, account, individual records or any extra site lookup.
    const followUp = resultStep(procedure);
    const confirmed = receiptConfirmed ?? result?.receiptConfirmed;
    const evidence = !network.preview && followUp ? "\nCase evidence: " + JSON.stringify({
      results: resultContext(result) ?? null,
      receipt: confirmed === true ? "confirmed" : confirmed === false ? "unconfirmed" :
        procedure==="delivery" ? "no_visible_record" : undefined
    }) + "\n" : "";
    // A question at any step can concern the whole process. Reference only
    // the verified public roles. A model-authored question can accompany the
    // user message as data, never the rendered card or a private form value.
    const intake = network.roleInstructions?.("Intake") ?? INTAKE_INSTRUCTIONS;
    const part = (key: keyof typeof INTAKE_OPERATIONS) =>
      network.operationInstructions?.("Intake",key) ?? INTAKE_OPERATIONS[key];
    const guidance = rule ? "Current step: " + procedure + ". Current Desk rule: " + rule +
      (fixed ? " Current question: "+fixedQuestions[fixed] : "") + " " : "";
    if (!network.preview && network.publicOptions) support = supportedSites(network.publicOptions().supported);
    const recent = (["SYNTHETIC", "IMPERSONATION", "INTIMATE", "Weave", "Frame", "post link",
      "method:face", "method:copy", "method:both", "method:none"] as const)
      .filter(label => topics?.includes(label));
    const history = recent.length ? "Earlier chat topics only (unverified, never consent): " + recent.join(", ") +
      ". Follow the latest correction. Use these labels only if relevant. " : "";
    const services = () => support?.length ? "Verified public options for this turn: " + JSON.stringify(support) +
      ". The services describe post types. The search method is separate from the post type. " +
      support.map(({name}) => name === "Frame"
        ? "Frame supports on-device face comparison on representative images only. Video footage remains unchecked. "
        : "Weave supports on-device face comparison on available public images. ").join("") +
      "Each site needs a connection. Image comparison needs separate consent. " : "";
    function intakePrompt(guide:boolean) {
      const parts = [intake, "You are Intake."];
      if (!network.preview) {
        if (rule) parts.push(part("followUp"), guidance, "Model usage may incur charges at the provider’s rates. No current price is available.");
        if (followUp) parts.push(part("caseEvidence"));
        if (activeReview.length) parts.push(part("review"));
        if (fixed) parts.push("Current choices: "+JSON.stringify(initialChoices[fixed].filter(label=>answers?.includes(label))));
        else parts.push(history, services());
      }
      if (guide) parts.push(part("guide"));
      parts.push(part(network.preview ? "preview" : "connected"));
      return parts.filter(Boolean).join("\n");
    }
    const operation = !rule ? "initial" : procedure==="change" ? "change" : followUp ? "results" :
      procedure==="identity" ? "identity" : "answer";
    function plannerPrompt() {
      const read = network.operationInstructions;
      const parts = [network.plannerInstructions];
      if (read) {
        parts.push(read("Planner","visitor"));
        if (operation !== "initial" && operation !== "change") parts.push(read("Planner","continuing"));
        parts.push(read("Planner",operation));
      }
      return parts.join("\n") +
        "\nYou are Planner. Respond in English. Preserve source identifiers and quoted evidence. " +
        "Lead the consultation using your role above. Site actions run separately under verified permissions. " +
        history + guidance + evidence + services() +
        "Respond with a single JSON object, no prose outside JSON. Never include URLs, HTML or claims of completed site actions. " +
        (rule ?
            "Visitor message. Allowed edit codes: "+JSON.stringify(allowed(options))+
            ". Answer choices: "+JSON.stringify(answers??[])+
            (procedure==="issue" && answers?.length ? ". For uncertainty propose the exact deferral label as answer. Do not infer a category." : "") +
            (followUp ? ". Count keys: checked, possible, held." : "") +
            (procedure==="progress" ? ' For a general question independent of these results use only {"kind":"explanation","reply":"…"}, without figures, status, proposals or case claims. Use discussion only for case-specific help.' : "") +
            (procedure==="change" ?
              " Current per-post turn: activeReview gives context, not a list to echo. An answer about an alteration to this version is not a change to the review request. " +
              "For this turn statement and discussion have exactly kind and reply. Never add reviewRefs, even unchanged or empty, to either. " +
              "Only priority can contain reviewRefs and requires the refocus edit. With ORDER or LIMIT use reviewRefs:\"APPEND\" for additions. " +
              "For count or receipt questions use the separate verified fields format." : "") :
            "Initial visitor message. Allowed search codes: "+JSON.stringify(searches)+
            ". Question IDs with public control labels: "+JSON.stringify(initialChoices));
    }
    const ask = async (role: "Intake" | "Planner", guide = false, intent?:string, reviewMode?:ReviewMode) => {
      onStage?.(role);
      const user = { role: "user", content: !network.preview && (intent || activeReview.length || currentQuestion)
        ? JSON.stringify({current:message, currentQuestion, activeReview:activeReview.map((original,i)=>({id:i+1,original})),
          reviewOnly:activeReview.only, reviewFirst:activeReview.first, intent, reviewMode})
        : message };
      const messages = [{role:"system",content:role === "Intake" ? intakePrompt(guide) : plannerPrompt()}, user];
      const initial = role==="Planner" && !network.preview && operation==="initial";
      const first = await callModel(messages, guide ? deskOptions.name : initial ? "Planner.initial" :
        network.preview ? undefined : role==="Intake" ? "Intake.followup" : "Planner.followup");
      if ("state" in first || !first.guideCall) return first;
      if (!guide || !network.publicOptions || signal.aborted) return { state: "STOP", calls: 0 } as const;
      const tool = checkStep?.("get_desk_options");
      if (tool && "state" in tool) return { state: tool.state, calls: 0 } as const;
      const id = first.guideCall;
      const guideOptions = network.publicOptions();
      support = supportedSites(guideOptions.supported);
      return callModel([{role:"system",content:intakePrompt(false)}, user,
        { role: "assistant", content: "", tool_calls: [
          { id, type: "function", function: { name: deskOptions.name, arguments: "{}" } },
        ] },
        { role: "tool", tool_call_id: id, content: JSON.stringify(guideOptions) },
      ], "Intake.followup");
    };
    // These fixed routes tend to ask for the public list even when it is
    // already in Intake's context. Leave the tool available if it is missing.
    const supplied = !network.preview && support?.length &&
      (modelRoute?.provider===bases.otari || modelRoute?.provider===bases.eu) &&
      (modelRoute.model===otariFixedModel ||
       modelRoute.model==="deepinfra:nvidia/NVIDIA-Nemotron-3.5-Lightning");
    const first = await ask("Intake", !rule && !!network.publicOptions && !supplied);
    if ("state" in first) return first;
    if (signal.aborted) return stop;
    let choice = intakeEnvelope(publicChoice(first.reply, !!network.publicOptions));
    // Older Intake versions may return prose. It can inform Planner, never finish
    // a connected turn, supply a capability, or skip the delegation budget.
    const legacy = !network.preview && exact(choice, ["reply"]) && safeReply(choice.reply) ? choice.reply : undefined;
    const requested = !network.preview && (plannerTurn(choice) || legacy !== undefined);
    if (!network.preview && !requested) { onInvalidReply?.("Intake"); return stop; }
    const budget = requested ? checkStep?.("Planner") : undefined;
    if (budget && "state" in budget) return { state: budget.state, calls: 0 };
    const planning = requested && network.delegate(network.start, "Planner", undefined, budget);
    if (requested && !planning) { onDelegationDenied?.(); return stop; }
    let reviewProposed = false;
    let progressQuery = false;
    if (planning) {
      const intent = choice && typeof choice==="object" && "intent" in choice &&
        typeof choice.intent==="string" ? choice.intent : legacy;
      const mode=record(choice) ? choice.reviewMode : undefined;
      const reviewMode=validMode(mode) ? mode : undefined;
      const next = await ask("Planner", false, intent, reviewMode);
      if ("state" in next) return next;
      if (signal.aborted) return stop;
      const original = publicChoice(next.reply, !!network.publicOptions);
      // Project a count request before normalization. Even on a fast reply,
      // never pair model prose about an earlier snapshot with live numbers.
      if (procedure==="progress" && !reviewMode && record(original)) {
        let query=original;
        if (original.kind==="discussion" && safeReply(original.reply) &&
            Array.isArray(original.fields) && original.fields.length) {
          const {kind,reply,...refs}=original;
          query=refs;
        }
        if (Object.keys(query).every(key=>["site","fields","status","reasons"].includes(key))) {
          progressQuery=true;
          choice=query;
        }
      }
      const order = procedure==="matches" ? currentReviewOrder(original,options,result) : undefined;
      if (!progressQuery) choice = order ?? visitorEnvelope(original,procedure,answers,options);
      // A general question cannot change the case, even if Intake mistook
      // a phrase such as "paid posts only" for a request to change scope.
      if (exact(choice, ["kind","reply"]) && choice.kind==="explanation" && safeReply(choice.reply)) {
        if (!procedure) return choice;
        const display = {reply:choice.reply};
        if (procedure==="progress" && exact(original,["kind","reply"]) && !/\p{N}/u.test(choice.reply))
          onProgressDisplay?.({result:display});
        return display;
      }
      // APPEND explicitly selects this message and keeps the earlier originals.
      // A per-post edit is staged only. The current question must still be live
      // when the visitor confirms it. No site, draft or answer is selected.
      if (procedure==="change" && reviewMode && options?.includes("refocus") &&
          record(choice) && choice.kind==="priority" && choice.edit==="refocus" && safeReply(choice.reply)) {
        const refs=choice.reviewRefs;
        // Some planners echo *all* the prior IDs for an order change. Only
        // offer the visitor a new, scope-preserving confirmation for that
        // exact echo. Never repair a restriction, omission or mixed edit.
        const echoedOrder=currentQuestion && reviewMode==="ORDER" && activeReview.length>0 &&
          exact(original,["kind","edit","reply","reviewRefs"]) && Array.isArray(refs) &&
          refs.length===activeReview.length && refs.every((id,i)=>id===i+1);
        const appending=refs==="APPEND" && (reviewMode==="LIMIT" || (reviewMode==="ORDER" && !("reviewOnly" in choice)));
        if (appending || echoedOrder) {
          choice={...choice,reviewRefs:[...activeReview.map((_,i)=>i+1),0]};
        }
      }
      // A fresh restriction needs both agents. Leaving reviewOnly out keeps
      // any existing limit. An order needs the current message, not just a
      // promise in prose or references to earlier requests.
      if (record(choice)) {
        const restricted=Array.isArray(choice.reviewOnly) && choice.reviewOnly.length>0;
        const current=Array.isArray(choice.reviewRefs) && choice.reviewRefs.includes(0);
        const clearAll=Array.isArray(choice.reviewRefs) && !choice.reviewRefs.length;
        const remove=Array.isArray(choice.reviewOnly) && !choice.reviewOnly.length;
        const reviewContext=!procedure || procedure==="matches" || procedure==="change" || "reviewRefs" in choice;
        const separate="nameCandidates" in choice || (procedure==="change" &&
          (choice.kind==="statement" || choice.kind==="discussion"));
        if (("reviewFirst" in choice && (!reviewMode || !current ||
            !!procedure && procedure!=="matches" && procedure!=="change")) ||
            (procedure==="change" && choice.kind==="priority" && Array.isArray(choice.reviewRefs) &&
              choice.reviewRefs.length && !current) ||
            (restricted && reviewMode!=="LIMIT" && reviewMode!=="RESET") ||
            ((remove || (clearAll && activeReview.only?.length && !separate)) && reviewMode!=="RESET") ||
            (reviewMode==="RESET" && (!activeReview.only?.length || (!clearAll && !(current && (remove || restricted))))) ||
            ((reviewMode==="ORDER" || reviewMode==="LIMIT") && reviewContext && !separate &&
              (!current || (reviewMode==="LIMIT" && !restricted)))) {
          onInvalidReply?.("Planner","priority");
          return stop;
        }
      }
      // A redundant discussion tag on an exclusion alone does not
      // authorize a withdrawal or a new connection. Validate the edit below.
      if (procedure==="matches" && exact(choice,["kind","fields","edit"]) && choice.kind==="discussion" &&
          Array.isArray(choice.fields) && !choice.fields.length &&
          (choice.edit==="exclude:Weave" || choice.edit==="exclude:Frame"))
        choice={fields:[],edit:choice.edit};
      // Resolve the alternate initial envelope before staging any proposal.
      if (record(choice) && choice.kind === "consultation") {
        const {kind, ...plan} = choice;
        const ids = plan.questions;
        if (procedure || network.preview || !questionPlan(ids) || !ids.length ||
            ["answer","edit","reviewRefs","nameCandidates"].some(key => key in plan) ||
            (record(original) && original.prompt===null) ||
            (plan.prompt!==undefined && (!record(plan.prompt) || !offeredLabel(plan.prompt.question,[ids[0]])))) {
          onInvalidReply?.("Planner");
          return stop;
        }
        choice = plan;
      }
      if (choice && typeof choice === "object" && (("kind" in choice && choice.kind === "priority") ||
          ("edit" in choice && choice.edit === "refocus"))) rejectedAction = "priority";
      // During a procedure only offered edits can change the selected issues.
      // Reject incompatible proposals before staging names or review text.
      if (record(choice) && (("reviewOnly" in choice && !("reviewRefs" in choice)) ||
          (procedure && ("suggestions" in choice ||
            ((personalQuestions.has(procedure) || procedure==="delivery") && "reviewRefs" in choice))))) {
        onInvalidReply?.("Planner", rejectedAction);
        return stop;
      }
      if (!network.preview && choice && typeof choice === "object" && "nameCandidates" in choice) {
        const { nameCandidates, ...rest } = choice;
        // Planner selects spans. Desk only checks origin and the current procedure.
        if ((rule && procedure !== "identity") || !Array.isArray(nameCandidates) ||
            nameCandidates.some(name => typeof name !== "string" || !name || name.trim() !== name ||
              name.includes("\n") || name.includes("\r") || !message.includes(name)) ||
            "answer" in rest || "reviewRefs" in rest ||
            ("edit" in rest && !searchFrom(rest.edit) && rest.edit !== "sites:none")) {
          onInvalidReply?.("Planner", rejectedAction);
          return stop;
        }
        onNameProposal?.(nameCandidates.length === 1 ? nameCandidates[0] : "");
        choice = rest;
      }
      if (!network.preview && choice && typeof choice==="object" && "edit" in choice &&
          choice.edit==="refocus" && !("reviewRefs" in choice)) {
        onInvalidReply?.("Planner", rejectedAction);
        return stop;
      }
      if (!network.preview && choice && typeof choice==="object" && "reviewRefs" in choice) {
        const {reviewRefs, reviewOnly, reviewFirst, ...answer} = choice as Record<string,unknown>;
        const selected=selectReview(message,activeReview,reviewRefs,reviewOnly,reviewFirst,reviewMode);
        if (!selected || !Array.isArray(reviewRefs) || "answer" in answer ||
            (typeof answer.edit==="string" && answer.edit.startsWith("edit:")) ||
            ((reviewOnly!==undefined || reviewFirst!==undefined) && procedure==="change" && answer.kind!=="priority")) {
          onInvalidReply?.("Planner", !selected && (reviewMode || activeReview.only?.length) ? "priority" : rejectedAction);
          return stop;
        }
        // A preference-only correction has no results to render. Keep
        // discussion separate: echoed IDs are not a request to clear.
        if (procedure==="matches" && exact(answer,["fields"]) && Array.isArray(answer.fields) && !answer.fields.length &&
            (reviewRefs.includes(0) || (!reviewRefs.length && activeReview.length))) {
          onReviewSelection?.(selected);
          return {reply:(reviewRefs.length ? "Review priority updated." : "Review priority cleared.")+
            (reviewMode ? " "+reviewSummary(selected,activeReview,reviewMode) : "")+
            " Your search and permissions are unchanged."};
        }
        if (procedure==="matches" && !("edit" in answer || "reviewSites" in answer)) {
          onInvalidReply?.("Planner",rejectedAction);
          return stop;
        }
        // Some responses echo context IDs on a per-post reply. Validate the
        // IDs above but never stage a new review order for a statement or chat.
        const contextOnly=procedure==="change" && exact(answer,["kind","reply"]) &&
          (answer.kind==="statement" || answer.kind==="discussion");
        if (!contextOnly) {
          if (procedure==="change" && !(exact(answer,["kind","edit","reply"]) &&
              answer.kind==="priority" && answer.edit==="refocus" && options?.includes("refocus") && safeReply(answer.reply))) {
            onInvalidReply?.("Planner", rejectedAction);
            return stop;
          }
          if (procedure==="change" && reviewMode) answer.reply=reviewSummary(selected,activeReview,reviewMode)+
            " Confirm to apply this change. No report will be sent.";
          // The session commits only after the response and action pass.
          reviewProposed = true;
          if (procedure==="matches" && reviewMode && activeReview.length && reviewRefs.includes(0) &&
              "reviewSites" in answer) onReviewSelection?.(selected,true);
          else onReviewSelection?.(selected);
        }
        choice = answer;
      }
    }
    const invalidReply = () => {
      onInvalidReply?.(planning ? "Planner" : "Intake", rejectedAction);
      return stop;
    };
    if (!network.preview && followUp) {
      // An unstructured delivery answer cannot verify a receipt. Project
      // only a standalone reply onto the same device status as status:true.
      // Safe procedural explanations already returned above. Discard
      // unsupported claims even when mislabeled as an explanation.
      if (procedure==="delivery" && !reviewProposed && (exact(choice,["reply"]) ||
          (exact(choice,["kind","reply"]) && (choice.kind==="discussion" || choice.kind==="explanation"))) &&
          plainReply(choice.reply))
        choice={fields:[],status:true};
      if (procedure!=="change" && record(choice) && ("reviewSites" in choice || ("question" in choice && "edit" in choice))) {
        return reviewOffer(choice,options,result) ?? invalidReply();
      }
      // If a legacy reply quotes figures without selecting a site, show
      // labeled device results instead of attaching totals to model numbers.
      const discussion = (reply:string,refs:Record<string,unknown>)=>{
        const fields=resultEnvelope(refs);
        const status=rule ? {rule,receiptConfirmed,delivery:procedure==="delivery"} : undefined;
        const facts=reviewTurn("matches",fields,options,result,status);
        if (!facts) return;
        if ("site" in fields && Array.isArray(fields.fields) && fields.fields.length && !fields.reasons) return facts;
        if (!/\p{N}/u.test(reply) && procedure!=="delivery")
          return {reply:displayDiscussion(reply,result)+"\n"+facts.reply};
        if (!("site" in fields) && Array.isArray(fields.fields) && fields.fields.length) {
          const current=resultContext(result)?.sites?.filter(row=>!row.earlier);
          const lines=current?.map(({site})=>reviewTurn("matches",{site,...fields},options,result,status)?.reply);
          if (lines?.length && lines.every(Boolean)) return {reply:lines.join("\n")};
        }
        return facts;
      };
      // A dedicated discussion turn can accompany verified facts but cannot
      // change scope, answer a factual question or invoke a site action.
      if (procedure!=="change" && record(choice) && !reviewProposed && choice.kind==="discussion" &&
          safeReply(choice.reply) && !("edit" in choice)) {
        const {kind,reply,...refs}=choice;
        if (!Object.keys(refs).length) return {reply:displayDiscussion(reply,result)};
        return discussion(reply,refs) ?? invalidReply();
      }
      // Only verified display fields survive an incidental explanation.
      // A mixed draft is a separate, reversible offer, never a direct edit.
      // Accept the legacy form of an explanation tied to specific reasons.
      if (procedure!=="change" && record(choice) && !reviewProposed && !("edit" in choice) &&
          !("kind" in choice) && safeReply(choice.reply) && Array.isArray(choice.reasons) && choice.reasons.length) {
        const {reply,...refs}=choice;
        const facts=discussion(reply,refs);
        if (facts) return facts;
      }
      let offer = false;
      if (record(choice) && ("fields" in choice || choice.status===true)) {
        const data = resultEnvelope(choice);
        if ("reply" in data && safeReply(data.reply)) {
          if (!("edit" in data) && !reviewProposed) delete data.reply;
          else if (canConfirmDraft && procedure==="matches" && typeof data.edit==="string" &&
              data.edit.startsWith("draft:")) {
            delete data.reply;
            offer = true;
          }
        }
        choice = data;
      }
      const status = rule ? {rule,receiptConfirmed,delivery:procedure==="delivery"} : undefined;
      const accepted = planning && reviewTurn(procedure==="change" ? "change" : "matches", choice, options, result, status);
      if (accepted && progressQuery) onProgressDisplay?.({result:accepted,
        render:latest=>reviewTurn("matches",choice,undefined,latest,status)?.reply});
      if (accepted && offer && "edit" in accepted && accepted.edit)
        return {reply:accepted.reply, draftOffer:accepted.edit};
      if (accepted) return accepted;
      return invalidReply();
    }
    if (!network.preview && choice && typeof choice === "object" && "reply" in choice && !safeReply(choice.reply)) {
      return invalidReply();
    }
    if (!rule && planning && choice && typeof choice === "object" && (
        "goal" in choice || "questions" in choice || "search" in choice || "sites" in choice ||
        "preference" in choice || "focus" in choice)) {
      const normalized = choice as Record<string,unknown>;
      const {sites,preference,search,questions,goal,prompt,...rest} = normalized as Record<string,unknown>;
      if (goal !== undefined && (!planning || (goal!=="investigate" && goal!=="prepare"))) return invalidReply();
      if (questions !== undefined && (!planning || network.preview || !questionPlan(questions))) return invalidReply();
      if (prompt && typeof prompt==="object" && "question" in prompt && questionPlan(questions)) {
        prompt.question = offeredLabel(prompt.question,questions) ?? prompt.question;
      }
      if (prompt !== undefined) {
        if (!questionPlan(questions) || !exact(prompt,["question","reply","actions"]) ||
            !safeReply(prompt.reply) || !Array.isArray(prompt.actions)) return invalidReply();
        const step=questions.find(id=>id===prompt.question);
        if (!step || (prompt.actions.length && !readPlan(JSON.stringify(prompt),
            {step,choices:initialChoices[step],sites:[]}))) return invalidReply();
      }
      if (search !== undefined) {
        if (!planning || network.preview || !searchFrom(search)) return invalidReply();
      }
      if (sites !== undefined && (!Array.isArray(sites) || !sites.every(site => site === "Weave" || site === "Frame") ||
          new Set(sites).size !== sites.length)) return invalidReply();
      const emptyPreference = preference == null || (typeof preference === "object" &&
        !Array.isArray(preference) && Object.entries(preference).every(([key,value]) =>
          ["PHOTO","VIDEO","PROFILE"].includes(key) && Array.isArray(value) && !value.length));
      const types = suggestedTypes(rest);
      if (emptyPreference && (types || (exact(rest,["reply"]) && text(rest.reply,Infinity)))) {
        const {preference: _empty,...usable} = choice as Record<string,unknown>;
        return usable;
      }
      if (types && reasonPlan(types,preference)) return choice;
      if (preference === undefined && exact(rest,["reply"]) && text(rest.reply,Infinity)) return choice;
    }
    if (planning && rule && exact(choice,["reply","answer","consultation"]) &&
        safeReply(choice.reply) && safeReply(choice.consultation) && typeof choice.answer==="string" &&
        answers?.includes(choice.answer)) return choice;
    if (planning && rule && exact(choice,["reply","answer"]) && safeReply(choice.reply) &&
        typeof choice.answer==="string" && (choice.answer==="verbatim" || answers?.includes(choice.answer))) return choice;
    if (planning && rule && compoundEdit(choice, procedure, options, answers)) return choice;
    const edit = planning && rule && editFrom(choice, options);
    if (edit) return choice;
    if (!rule && suggestedTypes(choice)) return choice;
    if ((exact(choice, ["reply"]) ||
        (exact(choice, ["reply", "suggestions"]) && Array.isArray(choice.suggestions) && !choice.suggestions.length)) &&
        text(choice.reply, Infinity)) return { reply: choice.reply };
    return invalidReply();
  };
}
