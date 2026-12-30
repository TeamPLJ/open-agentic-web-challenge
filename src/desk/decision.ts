// One workspace per tab. Opening a withdrawal decision suspends new
// work without revoking any existing grant. The executor owns its pause.
type Listener = () => void;
const lookups = new Set<Listener>();
const handshakes = new Set<Listener>();
let decision: { done: Promise<void>; release: () => void } | undefined;

function listen(set: Set<Listener>, listener: Listener) {
  set.add(listener);
  return () => { set.delete(listener); };
}
export const onPauseRequest = (listener:Listener) => listen(lookups,listener);
export const onPendingConnection = (listener:Listener) => listen(handshakes,listener);
export const decidingWithdrawal = () => !!decision;
export const pendingDecision = () => decision?.done;

export function requestInvestigationPause() {
  for (const pause of [...lookups]) pause();
}
export function beginWithdrawal() {
  if (decision) return;
  let release!: () => void;
  const done = new Promise<void>(resolve => { release = resolve; });
  decision = {done,release};
  requestInvestigationPause();
  for (const cancel of [...handshakes]) cancel();
}
export function finishDecision() {
  const pending = decision;
  decision = undefined;
  pending?.release();
}
