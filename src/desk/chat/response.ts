import { exact, record, type Obj } from "../../platform/common.ts";
import { safeReply } from "./reply-safety.ts";
import { questionPlan } from "./procedure.ts";
import { scopes, searchFrom, siteLabels, methodLabels, type Edit } from "./turn.ts";
import { reviewMode } from "./review-request.ts";

// These are spelling changes to a closed, already offered vocabulary.
// Never apply them to targets, user text, versions, credentials or tool arguments.
export function offeredLabel(value: unknown, labels: readonly string[]) {
  if (typeof value !== "string") return;
  const spelling=(label:string)=>label.trim().replaceAll("’","'").toLowerCase();
  const key = spelling(value);
  const found = labels.filter(label => spelling(label) === key);
  return found.length === 1 ? found[0] : undefined;
}

// Every caller names its own optional fields. [] can be an explicit change
// (notably reviewRefs), so there is no global empty-value removal.
export function optionalFields(input: Obj, nullable: string[], empty: string[] = []): Obj {
  return Object.fromEntries(Object.entries(input).filter(([key, value]) =>
    !(value === null && nullable.includes(key)) &&
    !(Array.isArray(value) && !value.length && empty.includes(key))));
}

export function intakeEnvelope(input: unknown) {
  if (!record(input) || input.delegate !== "Planner") return input;
  const result = optionalFields(input, ["intent", "context", "reviewMode"]);
  // An optional hint can be absent. A free-form label is neither a mode
  // nor an instruction. Never forward it, or relax the delegation schema.
  if (typeof result.reviewMode==="string" && !reviewMode(result.reviewMode))
    delete result.reviewMode;
  if (result.reply === "") delete result.reply;
  return result;
}

// A choice label names one dimension of the same search the editor offers.
// Resolve it once. No action can be inferred from prose, and a contradiction
// must not turn into a partial update of the other dimension.
function searchProposal(input:Obj, step:"sites"|"method", answers?:readonly string[], options?:readonly Edit[]) {
  const {kind,...rest}=input;
  const value=kind==="reply" ? rest : input;
  if (exact(value,["reply","answer"]) && typeof value.answer==="string" &&
      answers?.includes(value.answer)) return value;
  const edit=searchFrom(value.edit);
  if (!edit || !options?.includes(edit)) return;
  const {reply,answer}=value;
  if (exact(value,["reply","edit"])) return value;
  if (!exact(value,["reply","answer","edit"]) || typeof answer!=="string" ||
      !answers?.includes(answer)) return;
  const match=scopes.find(({code,site,method}) =>
    (step==="sites" ? siteLabels[site]===answer && (edit===code || edit==="method:"+method)
      : methodLabels[method]===answer && (edit===code || edit==="sites:"+site)));
  // Redundant answer + scope is one plan. Render that plan instead of
  // repeating a possibly contradictory choice prompt. A plain edit with
  // an accompanying answer (e.g. about price) keeps its explanation.
  if (match && options.includes(match.code) && safeReply(reply))
    return {reply:"Review your search plan — "+siteLabels[match.site]+" · "+methodLabels[match.method]+".",edit:match.code};
  // Repeating only the active answer still needs its usual confirmation.
  const labels=step==="sites" ? siteLabels : methodLabels;
  if (Object.entries(labels).some(([id,label])=>label===answer && edit===step+":"+id))
    return {reply,answer};
}

export function visitorEnvelope(input: unknown, step: string | undefined, answers?: readonly string[], options?:readonly Edit[]) {
  if (!record(input)) return input;
  const result = optionalFields(input, step ? ["suggestions"] :
    ["goal","prompt","suggestions","sites","questions","search","focus","preference"], ["suggestions"]);
  if (result.kind === "explanation") {
    // An explanation can never clear active review criteria.
    return optionalFields(result, ["questions","prompt"], ["questions","reviewRefs","sites"]);
  }
  if (!step) {
    if (record(result.prompt)) {
      const prompt=optionalFields(result.prompt,["fields"],["fields"]);
      // A question without controls cannot be used as a control set.
      // Keep the independent plan and let the UI offer a local retry.
      if (!("actions" in prompt)) prompt.actions=[];
      result.prompt=prompt;
    }
    if (questionPlan(result.questions) && result.questions.length &&
        !["answer","edit","reviewRefs","nameCandidates"].some(key=>key in result)) {
      if (result.language==="en") delete result.language;
      // The device supplies fixed wording and controls. A misplaced hint
      // with no actions can be discarded without guessing a different plan.
      const {prompt,questions}=result;
      const fixed=["subject","region","intimate","sites","method"];
      if (exact(prompt,["question","reply","actions"]) && safeReply(prompt.reply) &&
          Array.isArray(prompt.actions) && !prompt.actions.length &&
          typeof prompt.question==="string" && fixed.includes(prompt.question) &&
          fixed.includes(questions[0]) && prompt.question!==questions[0]) delete result.prompt;
    }
    if (Array.isArray(result.search) && result.search.length === 1) result.search = result.search[0];
    // Both initial formats keep unanswered choices open. Site mentions
    // cannot select a site or expand the search beyond the named sites.
    if (result.search !== undefined && (!("kind" in result) || result.kind==="consultation")) {
      const {search:codes,questions,sites}=result;
      const pair=scopes.find(s=>s.code===codes || (Array.isArray(questions) && Array.isArray(codes) && codes.length===2 &&
        codes.includes("sites:"+s.site) && codes.includes("method:"+s.method)));
      const openSite=(site:string)=> (Array.isArray(questions) && questions.includes("sites")) ||
        (Array.isArray(sites) && sites.length>0 &&
          (site==="both" ? !sites.includes("Weave") || !sites.includes("Frame") : !sites.includes(site)));
      const askMethod=Array.isArray(questions) && questions.includes("method");
      if (pair) {
        const askSite=openSite(pair.site);
        if (askSite && askMethod) delete result.search;
        else result.search=askSite ? "method:"+pair.method : askMethod ? "sites:"+pair.site : pair.code;
      } else {
        const code=searchFrom(codes);
        if ((code?.startsWith("sites:") && openSite(code.slice(6))) ||
            (code?.startsWith("method:") && askMethod)) delete result.search;
      }
    }
    return result;
  }
  if ("answer" in result) {
    if (offeredLabel(result.question,[step])) delete result.question;
    result.answer = offeredLabel(result.answer,answers ?? []) ?? result.answer;
  }
  if (step==="sites" || step==="method")
    return searchProposal(result,step,answers,options) ?? result;
  return result;
}

// Untrusted prose never becomes a result, receipt, approval or action.
// Caller validates the remaining keys and renders only device evidence.
export function resultEnvelope(input: Obj) {
  const value = optionalFields(input, ["reasons","status"], ["reasons"]);
  if (value.status === false) delete value.status;
  if ((value.status === true || (Array.isArray(value.reasons) && value.reasons.length)) && !("fields" in value)) value.fields = [];
  if (Array.isArray(value.fields)) {
    if (value.reply === "" || value.reply === null) delete value.reply;
    if (!("question" in value) && Array.isArray(value.actions) && !value.actions.length)
      delete value.actions;
  }
  return value;
}

// Investigation decisions keep all identifiers as supplied. Missing goals
// still go through the single-eligible-purpose check in chooseClue.
export function investigationEnvelope(value: unknown) {
  if (!record(value)) return value;
  if (value.reply==="hold" && typeof value.reason==="string" && value.reason.trim())
    return Object.fromEntries(Object.entries(value).filter(([k])=>k!=="reason"));
  return "choice" in value ? optionalFields(value,["goal"]) : value;
}

export function reviewEnvelope(value: unknown) {
  const input = Array.isArray(value) ? {plan:value} : value;
  if (!record(input)) return input;
  const result = optionalFields(input,["order"],["order"]);
  if (Array.isArray(result.plan)) result.plan = result.plan.map(row =>
    record(row) ? optionalFields(row,["group"]) : row);
  return result;
}

export function questionEnvelope(value: unknown) {
  if (!record(value)) return value;
  if (value.hold===true && typeof value.reason==="string" && value.reason.trim()) {
    const {reason,...rest}=value;
    return rest; // postQuestion must still verify an all-FACT hold with no choice.
  }
  if (!("choice" in value)) return value;
  const result = {...value};
  if (result.hold===false) delete result.hold;
  if ("reply" in result && (!("question" in result) || result.question===result.reply)) {
    result.question=result.reply;
    delete result.reply;
  }
  return result;
}
