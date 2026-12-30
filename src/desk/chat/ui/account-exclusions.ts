import { parseAccountName } from "../../capture/confirm-account.ts";
import type { Site } from "../../investigation/intake.ts";
import { element } from "./panel.ts";

type Account = { site: Site; alias: string; own: boolean; allowed: boolean; takenOver: boolean };
const names = { SOCIAL: "Weave", VIDEO: "Frame" };

/** Private case facts. No entry here is a public lookup clue or a grant. */
export function accountExclusions() {
  const field = element("#excluded-accounts");
  const list = element("#excluded-list");
  const editor = element("#exclusion-editor");
  const status = element("#exclusion-status");
  const active = element("#case-exclusions");
  const add = element<HTMLButtonElement>("#add-exclusion");
  const site = element<HTMLSelectElement>('[name="excludedSite"]');
  const handle = element<HTMLInputElement>('[name="excludedAlias"]');
  const role = element<HTMLSelectElement>('[name="excludedRole"]');
  let saved: Account[] = [];
  let editing: Account | undefined;
  let revise: ((facts: Account[]) => boolean) | undefined;

  function edit(account?: Account) {
    editing = account;
    site.value = account?.site ?? "";
    handle.value = account ? "@" + account.alias : "";
    role.value = account ? account.takenOver ? "COMPROMISED" : account.own ? "OWN" : "ALLOWED" : "";
    status.textContent = "Changes apply only after confirmation.";
    editor.hidden = false;
    add.hidden = true;
    draw();
    site.focus();
  }

  function cancel() {
    editing = undefined;
    editor.hidden = true;
    add.hidden = false;
    role.value = site.value = handle.value = "";
    status.textContent = "";
    draw();
  }

  function save(next: Account[]) {
    if (revise && !revise(next)) {
      status.textContent = "Could not update. Check for a conflicting impersonation statement. The previous list still applies.";
      return;
    }
    saved = next;
    cancel();
    status.textContent = revise ? "Updated. Recheck affected drafts before approving." : "Exclusions updated.";
  }

  function draw() {
    list.replaceChildren();
    for (const account of saved) {
      const label = "@" + account.alias;
      const name = names[account.site];
      const item = document.createElement("li");
      item.dataset.site = account.site;
      item.dataset.relationship = account.takenOver ? "takeover" : account.own ? "own" : "allowed";
      item.textContent = name + " · " + label + " · " + (account.takenOver ? "Possible takeover · hold impersonation only" : account.own ? "My account" : "Allowed account") + " ";
      for (const action of ["Edit", "Withdraw"]) {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = action;
        button.setAttribute("aria-label", action + " " + label + " on " + name);
        button.disabled = !editor.hidden;
        button.onclick = () => {
          if (!button.isConnected || !editor.hidden) return;
          if (action === "Edit") edit(account);
          else save(saved.filter(row => row !== account));
        };
        item.append(button);
      }
      list.append(item);
    }
  }

  add.onclick = () => edit();
  element("#cancel-exclusion").onclick = cancel;
  element("#confirm-exclusion").onclick = () => {
    const alias = parseAccountName(handle.value.trim());
    const key = site.value;
    if (!alias || (key !== "SOCIAL" && key !== "VIDEO") || !["OWN", "ALLOWED", "COMPROMISED"].includes(role.value)) {
      status.textContent = "Check the site and exact handle and choose your relationship.";
      return;
    }
    if (saved.some(row => row !== editing && row.site === key && row.alias === alias)) {
      status.textContent = "This account is already listed. Edit its existing entry.";
      return;
    }
    const takenOver = role.value === "COMPROMISED";
    const own = takenOver || role.value === "OWN";
    if (editing && editing.site === key && editing.alias === alias && editing.own === own && editing.takenOver === takenOver) return cancel();
    save([...saved.filter(row => row !== editing), { site: key, alias, own, allowed: !own, takenOver }]);
  };

  let investigation: AbortSignal | undefined;
  function reset() {
    saved = [];
    returnToIntake();
  }
  function returnToIntake() {
    investigation?.removeEventListener("abort", reset);
    investigation = undefined;
    revise = undefined;
    cancel();
    element("#exclusion-entry").append(field);
    active.hidden = true;
  }
  return {
    reset, returnToIntake,
    read() {
      if (editor.hidden) return saved.slice();
      status.textContent = "Confirm or cancel this account edit before continuing.";
      handle.focus();
    },
    activate(closed: AbortSignal, update: (facts: Account[]) => boolean) {
      investigation = closed;
      revise = update;
      active.append(field);
      active.hidden = false;
      closed.addEventListener("abort", reset, { once: true });
    },
  };
}
