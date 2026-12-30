// A selection belongs to one submit. Do not put the unselected draft in a
// model turn, a transcript, a provider preview, storage or a retry queue.
export function publicRange(value: string, start: number, end: number) {
  if (!Number.isInteger(start) || !Number.isInteger(end) ||
      start < 0 || end > value.length || end <= start) return;
  const message = value.slice(start, end);
  if (!message.trim()) return;
  return { message, remaining: value.slice(0, start) + value.slice(end) };
}

// Retrying one message goes through the same capture checks as a normal submit.
// The independent draft in the composer is never copied into this event.
export const retries = new WeakMap<Event, { message: string; controls: HTMLElement }>();

export const outgoing = new WeakMap<Event, ReturnType<typeof publicRange>>();
