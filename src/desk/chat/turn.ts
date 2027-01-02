import { exact, text } from "../../platform/common.ts";
import type { Procedure } from "./procedure.ts";

// Public proposals are UI edits or navigation, never a tool call or grant.
// Nothing in the model's free-form reply is interpreted as an action.
// One editable search scope. These values never include a connection or grant.
export const siteLabels = {Weave:"Weave",Frame:"Frame",both:"Both sites",none:"No public search"} as const;
export const methodLabels = {face:"Face photos",copy:"A shared copy",both:"Face and copy",none:"No photo"} as const;
export const scopes = (["Weave","Frame","both"] as const).flatMap(site =>
  (["face","copy","both","none"] as const).map(method =>
    ({ code: `scope:${site}:${method}` as const, site, method })));
const actions = [
  ...scopes.map(scope => scope.code),
  "sites:Weave","sites:Frame","sites:both","sites:none","sites:review",
  "method:face","method:copy","method:both","method:none",
  "explore:Weave","explore:Frame","explore:both","linked:Weave","linked:Frame","linked:both",
  "add:SYNTHETIC","add:IMPERSONATION","add:NCII",
  "replace:SYNTHETIC:IMPERSONATION","replace:SYNTHETIC:NCII",
  "replace:NCII:IMPERSONATION","replace:NCII:SYNTHETIC",
  "replace:IMPERSONATION:SYNTHETIC","replace:IMPERSONATION:NCII",
  "clarify:add","clarify:replace","clarify:dismiss","review","accounts",
  "draft:Weave","draft:Frame","draft:Weave:SYNTHETIC","draft:Frame:SYNTHETIC","draft:Weave:NCII","draft:Frame:NCII","hold","revisit","pause","results","resume","end","withdraw:Weave","withdraw:Frame","exclude:Weave","exclude:Frame","include:Weave","include:Frame",
  "renewPhoto:Weave","renewPhoto:Frame","restartList:Weave","restartList:Frame",
  "edit:subject","edit:region","edit:intimate","edit:last","refocus",
] as const;
export type Edit = typeof actions[number];
export const searches = [...scopes.map(s => s.code),
  "sites:Weave","sites:Frame","sites:both","method:face","method:copy","method:both","method:none"] as const;
export type Search = typeof searches[number];
export function searchFrom(value:unknown) { return searches.find(code => code === value); }

export function compoundEdit(value: unknown, step: Procedure | undefined, options?: readonly Edit[], answers?: readonly string[]) {
  if ((!step || !["subject","region","intimate"].includes(step)) || !exact(value, ["reply","answer","edit"]) || !text(value.reply, Infinity) ||
      typeof value.answer !== "string" || value.answer === "verbatim" || !answers?.includes(value.answer)) return;
  const edit = value.edit==="sites:none" ? value.edit : searchFrom(value.edit);
  return edit && options?.includes(edit) ? edit : undefined;
}

export type Turn = {
  step: Procedure;
  postQuestion?: string;
  options: Edit[];
  answers?: string[];
  result?: import("./review-turn.ts").Counts;
  receiptConfirmed?:boolean;
  confirmedMessage: string;
  current(): boolean;
  /** Display-only data from this same authorized, running lookup. */
  progressSummary?(): import("./review-turn.ts").Counts | undefined;
  offerReview?(sites: readonly ("Weave"|"Frame")[], confirm: () => boolean, canSaveCriteria?: boolean): void;
  offerDraft?(edit: Edit, confirm: () => boolean): void;
  accept?(result: unknown): boolean;
  apply(edit: Edit, confirmReview?: () => boolean): void | boolean;
};
export function allowed(options: readonly Edit[] | undefined) {
  return actions.filter(code => options?.includes(code));
}
export function editFrom(value: unknown, options?: readonly Edit[]) {
  if (!exact(value, ["reply","edit"]) || !text(value.reply, Infinity)) return;
  return allowed(options).find(code => value.edit === code);
}
