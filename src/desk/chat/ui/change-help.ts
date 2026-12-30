export const changeHint = "Describe the change you can confirm. Only include edits someone else made without your permission. Permission to share the original is separate.";
export const unconfirmed = "No change recorded. A question or resemblance cannot confirm an edit. If you made or allowed the edit, saw no change or are unsure, leave it on hold.";

// A private field stays local and requires an affirmative action. An edit or
// form reset invalidates it, even if the same value is subsequently retyped.
const confirmations = new WeakMap<HTMLInputElement,string>();
export function confirmChange(input:HTMLInputElement) {
  confirmations.set(input,input.value.trim());
}
export function changeField(input: HTMLInputElement, host: HTMLElement) {
  const button = document.createElement("button");
  button.type="button";
  const show=()=>{
    const value=input.value.trim();
    const confirmed=!!value && confirmations.get(input)===value;
    button.hidden=!value;
    button.textContent=confirmed?"Withdraw this confirmation":"I confirm someone else made this change without my permission";
    return confirmed ? value : undefined;
  };
  const reset=()=>{confirmations.delete(input);show();};
  button.onclick=()=>{
    if (!input.isConnected || input.disabled) return;
    if (show()) reset();
    else {confirmChange(input);show();}
  };
  host.append(button);
  input.addEventListener("input", reset);
  input.addEventListener("confirmed-on-device", show);
  input.form?.addEventListener("reset", () => {reset();queueMicrotask(show);});
  show();
  return show;
}
