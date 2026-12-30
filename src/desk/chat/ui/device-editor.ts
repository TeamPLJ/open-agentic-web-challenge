import { changeHint, confirmChange } from "./change-help.ts";
import { nameCorrection } from "./case-facts.ts";
import { element } from "./panel.ts";
import type { Prompt } from "./scoped-reply.ts";

const names:Record<string,string> = {
  subject:"Are you the person affected and 18 or older?", region:"Do you live in the United States?",
  intimate:"Does this involve private intimate material?", identity:"Name used by the account",
  addresses:"Post links, one per line", creationStatement:"Age when the material was created",
  change:"What did someone else change without your permission?", denial:"Publication permission",
  reason:"What should I check?", current:"Answer this question privately",
};

type Control = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
export function deviceEditor(intake: HTMLFormElement, prompt: () => Prompt | undefined,
    applied: (key: string, recordEdit?: () => void) => void, canEdit: () => boolean) {
  const panel = element("#device-edit");
  const field = element<HTMLSelectElement>("#device-field");
  const host = element("#device-control");
  const note = element("#device-effect");
  const submit = element<HTMLButtonElement>("#apply-device");
  const cancel = element<HTMLButtonElement>("#cancel-device");
  const chat = element<HTMLTextAreaElement>("#chat-message");
  const local = element("#local-reply");
  const control = (id:string) => intake.querySelector<Control>('[name="'+id+'"]');
  let before: HTMLElement | undefined;
  let subject: Prompt | undefined;
  let confirmed = "";
  let connectedName: ReturnType<typeof nameCorrection>;
  let value: Control | undefined;
  let opening = 0;
  let recordEdit: (() => void) | undefined;
  const inProgress = () => intake.hidden && !!element("#site-access").childElementCount;
  function close(focus = true) {
    const returning = focus && !panel.hidden;
    opening++;
    panel.hidden = true;
    local.inert = false;
    host.replaceChildren();
    value = subject = connectedName = undefined;
    confirmed = note.textContent = "";
    if (focus) (before?.checkVisibility() ? before : chat).focus({preventScroll:true});
    before = undefined;
    recordEdit = undefined;
    if (returning) intake.dispatchEvent(new Event("device-closed"));
  }
  function asksForChange(key:string) {
    return key === "change" || key === "current" &&
      (subject?.id.startsWith("change-") || subject?.owner?.getAttribute("name") === "change");
  }
  function draw() {
    confirmed = note.textContent = "";
    submit.textContent = "Apply";
    const key = field.value;
    const source = key === "current" && (subject?.owner instanceof HTMLSelectElement || subject?.owner instanceof HTMLInputElement)
      ? subject.owner : control(key);
    let node: Control;
    if (key === "reason") {
      const group = document.createElement("div");
      for (const box of Array.from(intake.querySelectorAll<HTMLInputElement>('[name="reason"]'))) {
        const item = document.createElement("label");
        const option = document.createElement("input");
        option.type = "checkbox";
        option.value = box.value;
        option.checked = box.checked;
        item.append(option, box.closest("label")!.textContent!.trim());
        group.append(item);
      }
      value = undefined;
      host.replaceChildren(group);
      return;
    }
    if (source instanceof HTMLSelectElement || key === "denial") {
      const select = document.createElement("select");
      if (source instanceof HTMLSelectElement) {
        for (const option of Array.from(source.options)) {
          const copy = new Option(option.text,option.value);
          copy.disabled = option.disabled;
          select.add(copy);
        }
        select.value = source.value;
      } else {
        select.add(new Option("I did not allow publication", "denied"));
        select.add(new Option("Leave unspecified", ""));
        select.value = (source as HTMLInputElement).checked ? "denied" : "";
      }
      node = select;
    } else {
      node = document.createElement(key === "addresses" || (key === "current" && subject?.localHandle === undefined) ? "textarea" : "input");
      node.value = key === "identity"
        ? connectedName?.read() ?? subject?.proposedName ?? source?.value ?? ""
        : source?.value ?? "";
      node.spellcheck = false;
      node.autocomplete = "off";
      if (key === "identity" && node instanceof HTMLInputElement) node.maxLength = 100;
    }
    if (key === "subject" || key === "region" || key === "intimate") {
      note.textContent = inProgress() ? "Changing this answer stops the investigation, ends existing permissions and cancels unused approvals. Sent reports and receipts remain unchanged."
        : "If this case is no longer eligible, investigation will stop. Changes affect this case only.";
    } else if (key === "identity") note.textContent = "Only confirmed names are compared with public profiles on this device. Changing the name resets related evidence and operator answers.";
    else if (key === "current") note.textContent = subject?.text ?? "";
    if (key === "change") note.textContent = changeHint;
    node.id = "device-value";
    node.setAttribute("aria-label",names[key]);
    const review = key === "identity" ? "Review name" : asksForChange(key) ? "Review change" : "Apply";
    submit.textContent = review;
    node.oninput = () => {
      if (confirmed) {
        confirmed = "";
        submit.textContent = review;
        note.textContent = key === "identity" ? "Review your new spelling before confirming." : changeHint;
      }
      if (key === "change" && node instanceof HTMLInputElement)
        submit.textContent = node.value.trim() ? review : "Clear change";
    };
    value = node;
    host.replaceChildren(node);
  }
  function commit(key: string) {
    const previous = recordEdit;
    close();
    // Pass only the field identity. Its contents must never enter the log.
    applied(key, key === "identity" ? previous : undefined);
  }
  function open(preferred?: string, onNameEdit?: () => void) {
    if (!canEdit() || (!inProgress() && intake.hidden)) return false;
    const current = prompt();
    if (panel.hidden) before = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    opening++;
    subject = current;
    recordEdit = onNameEdit;
    connectedName = nameCorrection(intake);
    const blocked = !element("#eligibility-help").hidden;
    const keys = ["subject","region"];
    if (!blocked) {
      keys.push("intimate");
      if (connectedName || (!intake.hidden && intake.querySelector('[value="IMPERSONATION"]:checked'))) keys.push("identity");
      if (!intake.hidden) {
        keys.push("reason","addresses","creationStatement");
        if (!control("denial")?.disabled) keys.push("denial");
        if (intake.querySelector('[value="SYNTHETIC"]:checked')) keys.push("change");
      }
      if (current?.reply && (current.id.startsWith("change-") || current.id.startsWith("answer-") || current.localHandle !== undefined)) keys.push("current");
    }
    field.replaceChildren(...keys.map(k => new Option(k === "current" && current?.localHandle !== undefined ? "Exact account handle" : names[k], k)));
    const requested = preferred === "statement" ? (keys.includes("identity") ? "identity" : keys.includes("change") ? "change" : "creationStatement")
      : preferred ?? current?.id;
    field.value = requested && keys.includes(requested) ? requested : keys.includes("current") ? "current" : keys[0];
    panel.hidden = false;
    local.inert = true;
    draw();
    field.focus({preventScroll:true});
    panel.scrollIntoView({block:"center"});
    return true;
  }
  field.onchange = draw;
  cancel.onclick = () => close();
  panel.addEventListener("keydown",event => { if (event.key === "Escape") { event.preventDefault(); close(); } });
  submit.onclick = () => {
    if (panel.hidden || !canEdit()) return;
    const key = field.value;
    const generation = opening;
    const raw = value?.value.trim() ?? "";
    const target = control(key);
    if (key === "identity") {
      if (!raw) { note.textContent = "Enter a name or cancel to leave it unchanged."; return; }
      if (confirmed !== raw) {
        confirmed = raw;
        note.textContent = "Use “" + raw + "” for on-device comparison with public profiles? This does not prove impersonation or who operates the account. Related evidence and operator answers will be checked again.";
        submit.textContent = "Confirm name";
        return;
      }
      if (connectedName) {
        if (!connectedName.current() || !connectedName.revise(raw)) {
          note.textContent = "The investigation has changed. Reopen the name check."; return;
        }
        commit(key); return;
      }
      if (intake.hidden || !intake.querySelector('[value="IMPERSONATION"]:checked')) return;
    }
    if (asksForChange(key) && raw && confirmed !== raw) {
      confirmed = raw;
      note.textContent = "“" + raw + "” Applies only to the material in this question. Leave it on hold if you are unsure.";
      submit.textContent = "I confirm someone else made this change without my permission";
      return;
    }
    if (key === "current") {
      const now = prompt();
      if (!subject?.reply || now?.id !== subject.id || now.owner !== subject.owner || now.localHandle !== subject.localHandle ||
          !raw || !subject.reply(raw, confirmed || undefined)) {
        note.textContent = "Check the current item and answer. Nothing was applied."; return;
      }
    } else if (key === "reason") {
      if (intake.hidden) return;
      const selected = new Set(Array.from(host.querySelectorAll<HTMLInputElement>("input:checked"),box=>box.value));
      for (const box of Array.from(intake.querySelectorAll<HTMLInputElement>('[name="reason"]'))) {
        if (box.checked !== selected.has(box.value)) box.click();
      }
    } else if (target) {
      if (["subject","region","intimate"].includes(key)) {
        if (!raw) { note.textContent = "Choose an answer before applying it."; return; }
        if (raw === target.value) { close(); return; }
        if (intake.hidden) intake.dispatchEvent(new Event("correct-eligibility"));
      }
      if (intake.hidden || target.disabled || opening !== generation) {
        note.textContent = "This item can no longer be edited. Existing requests are unchanged."; return;
      }
      if (key === "denial") (target as HTMLInputElement).checked = raw === "denied";
      else target.value = raw;
      target.dispatchEvent(new Event("input",{bubbles:true}));
      if (key === "change" && raw && target instanceof HTMLInputElement && target.value === confirmed) {
        confirmChange(target);
        target.dispatchEvent(new Event("confirmed-on-device"));
      }
      target.dispatchEvent(new Event("change",{bubbles:true}));
    }
    commit(key);
  };
  return { open, close };
}
