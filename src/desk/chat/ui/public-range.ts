// Retrying one message goes through the same capture checks as a normal submit.
// The independent draft in the composer is never copied into this event.
export const retries = new WeakMap<Event, { message: string; controls: HTMLElement }>();

// A normal submit captures the whole draft once, regardless of selection.
export const outgoing = new WeakMap<Event, { message: string; remaining: string }>();
