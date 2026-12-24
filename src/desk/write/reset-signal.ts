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
