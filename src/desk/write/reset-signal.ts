import type { ResetSignal } from "./send-write.ts";

/** The write path's reset signal over an `AbortSignal` that aborts when the connection ends. */
export function resetOnAbort(signal: AbortSignal): ResetSignal {
  return {
    fired: () => signal.aborted,
    once: new Promise<void>((resolve) => {
      if (signal.aborted) resolve();
      else signal.addEventListener("abort", () => resolve(), { once: true });
    }),
  };
}

/**
 * Runs `discard` each time the connection in use ends. `current` gives the signal of the
 * connection in use now, so the next one is watched as soon as one ends.
 */
export function onEveryReset(current: () => ResetSignal, discard: () => void): void {
  void current().once.then(() => {
    onEveryReset(current, discard);
    discard();
  });
}
