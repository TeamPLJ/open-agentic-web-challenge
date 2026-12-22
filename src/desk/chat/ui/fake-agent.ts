import type { RunAgent } from "../types.ts";

/** Stands in for R05 until it is connected. It calls no model and repeats the message. */
export const runAgent: RunAgent = async ({ message }) => ({
  reply: `Demo reply (no model is connected). You wrote: ${message}`,
});
