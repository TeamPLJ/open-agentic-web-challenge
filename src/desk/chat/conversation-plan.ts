import type { ChatSession } from "./types.ts";
import type { DeskNetwork } from "../executor/desk-network.ts";
import { procedureRule, questionPlan, type IntakeQuestion, type Procedure } from "./procedure.ts";

export type StepContext = {
  step: Procedure;
  // Labels come only from the fixed controls below. Never send a rendered
  // question, a post, a form field, a filename or a previous utterance.
  choices: string[];
  identityStep?:"unauthorized"|"captureOther";
  available?: Partial<Record<IntakeQuestion,string[]>>;
  sites: ("Weave" | "Frame")[];
  method?: "face" | "copy" | "both" | "none";
  result?: { checked: number; possible: number; held: number; representativeOnly: boolean; reasons?:string[] };
};
export type Plan = { question: Procedure; reply: string; actions: string[] };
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

import { safeReply } from "./reply-safety.ts";
import { counts, renderCounts, resultContext } from "./review-turn.ts";
export { safeReply };

// The callback that owns this exact question rechecks its case and version
// before binding any of these names. No function or URL comes from the model.
export function readPlan(raw: string, context: StepContext): Plan | undefined {
  let data;
  try { data = JSON.parse(raw); } catch { return; }
  const choices=context.available ?
    (typeof data?.question==="string" && Object.hasOwn(context.available,data.question) ?
      context.available[data.question as IntakeQuestion] : undefined) :
    data?.question===context.step ? context.choices : undefined;
  if (!choices || !data || typeof data !== "object" ||
      Object.keys(data).sort().join() !== (context.step==="matches" ? "actions,fields,question" : "actions,question,reply") ||
      !Array.isArray(data.actions) || !data.actions.length ||
      new Set(data.actions).size !== data.actions.length ||
      !data.actions.every((name: unknown) => typeof name === "string" && choices.includes(name) && labels.has(name))) return;
  const required = choices.filter(name => name!=="Account options");
  if (!required.every(name => data.actions.includes(name))) return;
  if (context.step==="matches") {
    const reply = renderCounts(data.fields,context.result,true);
    return reply ? {question:context.step, reply, actions:data.actions} : undefined;
  }
  if (!safeReply(data.reply)) return;
  return data;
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
  const alternatives:Partial<Record<IntakeQuestion,string[]>>={};
  for (const id of available ?? []) {
    const actions=context.available?.[id as IntakeQuestion];
    if (!actions?.length || knownChoices(actions).length!==actions.length) return;
    alternatives[id as IntakeQuestion]=[...actions];
  }
  const goal=session.view().goal;
  const input = { ...(available ? {available,choices:alternatives} : {step,choices}), sites, method,
    ...(goal && {goal}), ...(result && {result:resultContext(result)})};
  const messages = [
    {role:"system", content:network.plannerInstructions +
      "\nThis is a verified stage update, not a user message. Return only JSON. " +
      (available ? "Choose one missing question from available. "+available.map(id=>id+": "+procedureRule(id==="identity" && context.identityStep ? context.identityStep : id as IntakeQuestion)).join(" ") :
        "Question ID: "+step+". "+rule) +
      (step==="matches" ? " Keys: question, actions, fields. Count keys: "+JSON.stringify(counts) :
        " Keys: question, actions, reply.")},
    {role:"user", content: JSON.stringify(input)},
  ];
  const response = await session.askForLookup(messages, signal);
  if (signal.aborted || !("reply" in response)) return;
  const plan=readPlan(response.reply,context);
  return !signal.aborted ? plan : undefined;
}
