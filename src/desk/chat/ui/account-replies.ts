import { parseAccountName } from "../../capture/confirm-account.ts";
import { element } from "./panel.ts";
import type { Prompt } from "./scoped-reply.ts";

// A lookup clue and an exclusion are separate actions in both editors. OCR output
// never becomes a clue until the visitor confirms both the name and site.
export function accountReplies() {
  const editor = element("#exclusion-editor");
  const site = element<HTMLSelectElement>('[name="excludedSite"]');
  const handle = element<HTMLInputElement>('[name="excludedAlias"]');
  const role = element<HTMLSelectElement>('[name="excludedRole"]');
  const cancel = element<HTMLButtonElement>("#cancel-exclusion");
  const confirm = element<HTMLButtonElement>("#confirm-exclusion");
  const file = element<HTMLInputElement>("#capture");
  const captured = element("#account-review");
  const alias = element<HTMLInputElement>('[name="alias"]');
  const source = element<HTMLSelectElement>('[name="captureSite"]');
  const checked = element<HTMLInputElement>('[name="confirmed"]');
  const add = element<HTMLButtonElement>("#add-exclusion");
  const notify = (field: Element) => field.dispatchEvent(new Event("input", {bubbles:true}));
  const choose = (value: string) => { source.value = value; notify(source); };
  const siteName = (value: string) => value === "SOCIAL" ? "Weave" : "Frame";
  function enter(raw: string) {
    if (!raw.startsWith("@") || !parseAccountName(raw)) return false;
    if (editor.hidden) {
      if (element("#intake").hidden) return false;
      element<HTMLButtonElement>("#enter-account").click();
      alias.value = raw;
      notify(alias);
      return true;
    }
    // No inference of ownership, authorization, takeover or site from prose.
    handle.value = raw;
    return true;
  }
  function current(): Prompt | undefined {
    if (!editor.hidden) {
      const missing = !site.value ? "Choose the site." : !handle.value ? "Choose Edit on device to enter the exact @handle privately." :
        !role.value ? "What is your relationship to this account?" : "";
      const desc = [site.value && siteName(site.value),role.value && role.selectedOptions[0].text].filter(Boolean).join(" · ");
      return {id:"accounts",owner:handle,localHandle:handle.value,text:[desc,missing || "Confirm the account relationship. A suspected takeover holds impersonation only.",element("#exclusion-status").textContent].filter(Boolean).join(" "),
        choices:[...(!site.value ? ["SOCIAL","VIDEO"].map(value => [siteName(value),()=>{ site.value=value; }] as [string,()=>void]) : []),
          ...(!role.value ? Array.from(role.options).filter(o=>o.value).map(o=>[o.text,()=>{role.value=o.value;}] as [string,()=>void]) : []),
          ...(!missing ? [["Confirm account",()=>confirm.click()] as [string,()=>void]] : []),["Cancel",()=>cancel.click()]],
        reply:raw=>{
          if (enter(raw)) return true;
          if (!handle.value && parseAccountName(raw)) { handle.value=raw; return true; }
          return false;
        }};
    }
    if (!captured.hidden && !checked.checked && !element("#intake").hidden) {
      const typed = captured.dataset.typed === "true";
      const skip = () => element<HTMLButtonElement>("#remove-account-clue").click();
      return {id:"capture",owner:alias,localHandle:alias.value,text:(typed ? "Check the account to look up. " : "Check the screenshot on this device. ") + (alias.value ? "Check the handle below." : "Choose Edit on device to enter the exact @handle privately.") +
        (source.value ? " · " + siteName(source.value) : " Choose a site."),
        choices:[["Weave",()=>choose("SOCIAL")],["Frame",()=>choose("VIDEO")],
          ...(source.value && parseAccountName(alias.value) ? [["Confirm account",()=>checked.click()] as [string,()=>void]] : []),[typed ? "Skip account" : "Skip screenshot",skip]],
        reply:raw=>{
          if (!parseAccountName(raw)) return false;
          alias.value=raw;notify(alias);return true;
        }};
    }
  }
  return {current, enter, file, add};
}
