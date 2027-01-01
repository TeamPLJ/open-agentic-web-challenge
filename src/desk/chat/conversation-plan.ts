import type { ChatSession } from "./types.ts";
import type { DeskNetwork } from "../executor/desk-network.ts";
import { procedureRule, questionPlan, type IntakeQuestion, type Procedure } from "./procedure.ts";

type Source = "default" | "proposed" | "user" | "unknown";
export type ScopeSource = Readonly<{sites: Source; method: Source}>;
function source(value?: Source): Source {
  return value === "default" || value === "proposed" || value === "user" ? value : "unknown";
}

export type StepContext = {
  scopeSource?: ScopeSource;
  step: Procedure;
  // Labels come only from the fixed controls below. Never send a rendered
  // question, a post, a form field, a filename or a previous utterance.
  choices: string[];
  identityStep?:"unauthorized"|"captureOther";
  available?: Partial<Record<IntakeQuestion,string[]>>;
  sites: ("Weave" | "Frame")[];
  method?: "face" | "copy" | "both" | "none";
  result?: import("./review-turn.ts").Counts;
};
export type Plan = { fallback?: boolean; question: Procedure; reply: string; actions: string[] };
// These labels describe possible controls, never which question comes first.
// The current UI constructs its own choices and checks the proposal against them.
export const initialChoices = {
  subject:["Yes","No"], region:["Yes","No"], intimate:["Yes","No","Unsure"],
  issue:["Intimate images shared without permission","Altered or synthetic images","Impersonation"],
  sites:["Weave","Frame","Both sites","No public search"],
  method:["Face photos","A shared copy","Face and copy","No photo"],
  identity:["Not now"],
} satisfies Record<IntakeQuestion,string[]>;
const labels = new Set([
  "Intimate images shared without permission", "Altered or synthetic images", "Impersonation",
  "Yes", "No", "Unsure", "Weave", "Frame", "Both sites", "No public search",
  "Face photos", "A shared copy", "Face and copy", "No photo", "Review investigation",
  "Change sites", "Account options", "Connect Weave", "Connect Frame",
  "Reconnect Weave", "Reconnect Frame", "Review possible matches", "View investigation",
  "Include images", "Exclude images", "Attach photos", "Skip face comparison",
  "Skip copy comparison", "Review results", "Review possible alterations",
  "Check for intimate images shared without consent", "Allow drafts", "Not now",
]);
export function knownChoices(choices: string[]) {
  return choices.filter(value => labels.has(value));
}

import { offeredLabel, optionalFields } from "./response.ts";
import { proposal } from "./case-model.ts";
import { safeReply } from "./reply-safety.ts";
import { record } from "../../platform/common.ts";
import { counts, renderCounts, resultContext } from "./review-turn.ts";
export { safeReply };

// The callback that owns this exact question rechecks its case and version
// before binding any of these names. No function or URL comes from the model.
export function readPlan(raw: string | undefined, context: StepContext): Plan | undefined {
  if (typeof raw !== "string") return;
  let parsed: unknown;
  try { parsed = proposal(raw); } catch {
    // Some providers return the question as text. Only a fixed, local step
    // can continue without a structured proposal. Never display the prose:
    // even a plausible question may offer a choice the screen cannot honor.
    const line = raw.trim();
    if (context.available || !["subject","region","intimate","issue","sites","method","scope","connect","photos"].includes(context.step) ||
        !context.choices.length || knownChoices(context.choices).length !== context.choices.length ||
        new Set(context.choices).size !== context.choices.length ||
        line.length > 400 || !/^[A-Za-z][^?{}\[\]`"<>\r\n]*\?$/u.test(line) || !safeReply(line)) return;
    return {question:context.step, reply:"", actions:[...context.choices], fallback:true};
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return;
  const data = optionalFields(parsed as Record<string,unknown>, ["fields"], ["fields"]);
  const offered=context.available ? Object.keys(context.available) : [context.step];
  const named=offeredLabel(data.question,offered);
  const step=offeredLabel(data.step,offered);
  if ("step" in data && !step || step && named && step!==named) return;
  delete data.step;
  // A fixed stage belongs to the caller. A sentence in its legacy ID field
  // cannot determine button meaning. Keep the local question instead.
  const sentence=!named && safeReply(data.question) && /[.?!。？！]$/u.test(data.question.trim()) &&
    !procedureRule(data.question.trim().toLowerCase() as Procedure);
  if ("question" in data && !named && !sentence) return;
  if (context.available && sentence) return;
  const id = named ?? step ?? (!context.available ? context.step : undefined);
  if (!id) return;
  const choices = context.available ? context.available[id as IntakeQuestion] : context.choices;
  if (!context.available && !("actions" in data)) data.actions=choices;
  if (!choices || !Array.isArray(data.actions) || !data.actions.length) return;
  // Only discard commentary on a read-only stage. Never render model counts.
  if (context.step==="matches" && (data.reply == null || data.reply==="" || safeReply(data.reply)))
    delete data.reply;
  const expected = context.step==="matches" ? "fields" : "reply";
  if (Object.keys(data).some(k=>!["actions","question",expected].includes(k))) return;
  const actions: string[] = [];
  for (const action of data.actions) {
    const label = offeredLabel(action,choices);
    if (!label || !labels.has(label) || actions.includes(label)) return;
    actions.push(label);
  }
  const required = choices.filter(name => name!=="Account options");
  if (!required.every(name => actions.includes(name))) return;
  if (context.step==="matches") {
    let keys=data.fields;
    if (record(keys)) {
      const fields=keys;
      const order=Object.keys(fields).filter(key=>key!=="reasons");
      // Object values are never used as evidence. A conflict loses only
      // the proposed order. Actual figures always come from the device.
      keys=order.length===counts.length && counts.every(k=>Object.hasOwn(fields,k) &&
        fields[k]===context.result?.[k]) ? order : counts;
    }
    const reply = renderCounts(keys,context.result,true);
    return reply ? {question:context.step, reply, actions} : undefined;
  }
  if (!safeReply(data.reply)) return;
  if (sentence || data.reply.trim()===procedureRule(id as Procedure)?.trim())
    return {question:id as Procedure,reply:"",actions:[...choices],fallback:true};
  return {question:id as Procedure, reply:data.reply, actions};
}

export async function planControls(session: ChatSession, network: DeskNetwork, context: StepContext, signal: AbortSignal) {
  if (signal.aborted || (!context.available && !context.choices.length) || session.pendingChange() || !session.view().model?.ready ||
      !network.delegate(network.start, "Planner")) return;
  // Rebuild a closed projection. In particular, never stringify a DOM task.
  const {step, choices, sites, method, result} = context;
  const rule = procedureRule(step);
  if (!rule || knownChoices(choices).length !== choices.length ||
      !sites.every(s=>s==="Weave" || s==="Frame") || (method && !["face","copy","both","none"].includes(method))) return;
  const available=context.available && Object.keys(context.available);
  if (available && (step!=="plan" || available.length<2 || !questionPlan(available))) return;
  // A more specific description can apply to an offered ID without renaming it.
  const descriptions: Record<string,string> = available ? {} : {[step]:rule};
  const alternatives:Partial<Record<IntakeQuestion,string[]>>={};
  for (const id of available ?? []) {
    const actions=context.available?.[id as IntakeQuestion];
    if (!actions?.length || knownChoices(actions).length!==actions.length) return;
    const description = procedureRule(id==="identity" && context.identityStep ? context.identityStep : id as IntakeQuestion);
    if (!description) return;
    descriptions[id] = description;
    alternatives[id as IntakeQuestion]=[...actions];
  }
  const goal=session.view().goal;
  const input = { ...(available ? {available,choices:alternatives} : {step,choices}), sites, method,
    ...(step !== "matches" && {scopeSource:{
      sites:source(context.scopeSource?.sites), method:source(context.scopeSource?.method)
    }}),
    ...(goal && {goal}), ...(result && {result:resultContext(result)})};
  const messages = [
    {role:"system", content:network.plannerInstructions +
      "\n" + (network.operationInstructions?.("Planner",step==="matches" ? "summary" : "stage") ?? "") +
      "\nThis is a verified stage update, not a user message. Return only JSON." +
      "\nQuestion descriptions by ID: "+JSON.stringify(descriptions)+"\n" +
      (step==="matches" ? "Keys: question, actions, fields. Omit reply and all edits. Count keys: "+JSON.stringify(counts) :
        available ? "Keys: question, actions, reply." : "Write only {\"reply\":\"one short question for the visitor\"}. Desk already owns the step and controls.")},
    {role:"user", content: JSON.stringify(input)},
  ];
  const response = await session.askForLookup(messages, signal);
  if (signal.aborted || !("reply" in response)) return;
  const plan=readPlan(response.reply,context);
  return !signal.aborted ? plan : undefined;
}
