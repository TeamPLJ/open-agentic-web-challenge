import { element } from "./panel.ts";
import type { Prompt } from "./scoped-reply.ts";

type Revision = { current: () => boolean; read: () => string; revise: (name: string) => boolean };
const revisions = new WeakMap<HTMLFormElement, () => Revision | undefined>();
export function bindNameCorrection(form: HTMLFormElement, live: AbortSignal, provide: () => Revision | undefined) {
  revisions.set(form, provide);
  live.addEventListener("abort", () => { if (revisions.get(form) === provide) revisions.delete(form); }, {once:true});
}
export function nameCorrection(form: HTMLFormElement) {
  return revisions.get(form)?.();
}

type Eligibility = "subject" | "region" | "intimate";

/** One private editor over the same fields as Case details. Only the name is
 * free text. It remains a proposal until the visitor confirms that exact value. */
export function caseFacts(hasLinkedPosts: () => boolean) {
  const form = element<HTMLFormElement>("#intake");
  const select = (name: Eligibility) => element<HTMLSelectElement>('#intake [name="' + name + '"]');
  const input = (name: string) => element<HTMLInputElement>('#intake [name="' + name + '"]');
  const reason = element<HTMLInputElement>('#intake [value="IMPERSONATION"]');
  const identity = input("identity");
  const unauthorized = input("unauthorized");
  const confirmed = input("confirmed");
  const other = input("captureOther");
  const alias = input("alias");
  const site = element<HTMLSelectElement>('#intake [name="captureSite"]');
  let proposed = "";
  let skipped = false;
  const answered = new Set<HTMLInputElement>();
  let revision = 0;

  function reset() {
    revision++;
    proposed = "";
    skipped = false;
    answered.clear();
  }
  form.addEventListener("reset", reset);
  reason.addEventListener("change", reset);
  identity.addEventListener("input", reset);
  for (const box of [unauthorized, other]) box.addEventListener("change", () => {
    revision++;
    answered.add(box);
  });
  unauthorized.addEventListener("scope-changed", () => {
    revision++;
    answered.delete(unauthorized);
  });
  function newCapture() {
    revision++;
    answered.delete(other);
  }
  confirmed.addEventListener("change", newCapture);
  element("#capture").addEventListener("change", newCapture);
  alias.addEventListener("input", newCapture);
  site.addEventListener("input", newCapture);

  function correct(field: Eligibility) {
    if (field !== "subject" && field !== "region" && field !== "intimate") return false;
    const control = select(field);
    if (!control.value) return false;
    // Only the investigation owner may revoke grants and reopen this form.
    // A restored or already sent case cannot be reopened by changing the DOM.
    if (form.hidden) {
      form.dispatchEvent(new Event("correct-eligibility"));
      if (form.hidden) return false;
    }
    // Invalidate only the pending name. Link/capture changes invalidate
    // their own answers via the corresponding scope listeners.
    revision++;
    proposed = "";
    control.value = "";
    control.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  }

  function offerName(name: string) {
    if (form.hidden || !reason.checked || identity.value.trim()) return false;
    revision++;
    skipped = false;
    proposed = name;
    return true;
  }

  function next(deferPrivate = false) {
    const intimate = select("intimate").value;
    const ready = (deferPrivate && !intimate) || ["yes", "no", "unknown"].includes(intimate);
    if (form.hidden || !reason.checked || select("subject").value !== "SELF_ADULT" ||
        select("region").value !== "US" || !ready) return;
    if (!identity.value.trim() && !skipped) return identity;
    if (hasLinkedPosts() && !unauthorized.checked && !answered.has(unauthorized)) return unauthorized;
    if (confirmed.checked && !other.disabled && !other.checked && !answered.has(other)) return other;
  }

  function current(deferPrivate = false): Prompt | undefined {
    const field = next(deferPrivate);
    if (!field) return;
    const version = revision;
    const valid = () => version === revision && next(deferPrivate) === field;
    if (field === identity) {
      const finish = (value: string) => {
        if (!valid()) return;
        revision++;
        proposed = "";
        skipped = !value;
        identity.value = value;
        if (value) identity.dispatchEvent(new Event("input", { bubbles: true }));
        identity.dispatchEvent(new Event("change", { bubbles: true }));
      };
      const hold = () => finish("");
      if (proposed) {
        const name = proposed;
        return { id: "identity", proposedName: name, text: "Is “" + name + "” the name used by the account? I’ll compare it with public profiles on this device. This alone cannot prove impersonation or who runs the account.",
          choices: [["Confirm name", () => finish(name)], ["Edit name", () => {
            if (valid()) { revision++; proposed = ""; }
          }], ["Not now", hold]] };
      }
      return { id: "identity",
        text: "Enter the name used on the account or skip this step.",
        notice: "Give the name used on the account. You can skip this. Your full chat message goes to your AI provider.",
        choices: [["Not now", hold]],
        reply(raw) {
          if (!valid() || !raw.trim() || raw.includes("\n") || raw.includes("\r")) return false;
          revision++;
          proposed = raw;
          return true;
        } };
    }
    const capture = field === other;
    const answer = (yes: boolean) => {
      if (!valid() || field.disabled) return;
      if (yes) field.click();
      else { revision++; answered.add(field); }
    };
    return {
      id: capture ? "captureOther" : "unauthorized",
      text: (capture
        ? "Is the confirmed account someone else’s account impersonating you without permission using the name you gave?"
        : "For the posts you identified, is someone else posing as you without permission on an account they run?"),
      notice: "For your own account, allowed sharing or a suspected takeover, use Manage accounts instead. Button choices stay local. Text sent in chat goes to your AI provider.",
      choices: [["Yes", () => answer(true)], ["No", () => answer(false)], ["Not now", () => answer(false)],
        ["Manage accounts", () => { if (valid()) element<HTMLButtonElement>("#add-exclusion").click(); }]],
    };
  }

  return { current, correct, reset, offerName };
}
