// Only the code that creates a live control can bind a lookup command.
// Translated labels, attributes and model text do not grant actions.
export type Command = "pause" | "resume" | "end" | "results" | "hold" | "revisit" | "renewPhoto:Weave" | "renewPhoto:Frame" | "restartList:Weave" | "restartList:Frame";
const commands = new WeakMap<HTMLButtonElement,{key:Command,paused:boolean}>();
export function command(button:HTMLButtonElement,key:Command,paused=false) {
  commands.set(button,{key,paused});
  return button;
}
export function binding(button:HTMLButtonElement) {
  if (button.isConnected && !button.disabled && !button.hidden) return commands.get(button);
}
// Bind each withdrawal to the original active grant. The button can be
// redrawn as results arrive, but a new login must never inherit the offer.
type Source = "Weave" | "Frame";
const withdrawals = new WeakMap<HTMLButtonElement, { source: Source; signal: AbortSignal }>();
export function bindWithdrawal(button: HTMLButtonElement, source: Source, signal: AbortSignal) {
  withdrawals.set(button, {source, signal});
}
export function withdrawal(area: HTMLElement, source: Source) {
  for (const button of Array.from(area.querySelectorAll("button"))) {
    const entry = withdrawals.get(button);
    if (entry?.source === source && !entry.signal.aborted && button.isConnected && !button.disabled && !button.hidden)
      return {button, signal:entry.signal};
  }
}


// One case owns the plan. A chat proposal captures its revision and the
// connection it saw, never a text label or an authority to open a window.
type Offer = (source:Source, add:boolean)=>(()=>boolean)|undefined;
const plans=new WeakMap<HTMLElement,Offer>();
export function bindPlan(area:HTMLElement,offer:Offer) {
  plans.set(area,offer);
  return ()=>{ if (plans.get(area)===offer) plans.delete(area); };
}
export function exclusion(area:HTMLElement,source:Source,add=false) {
  const offered=plans.get(area);
  const run=offered?.(source,add);
  if (run) return ()=>plans.get(area)===offered && run();
}
