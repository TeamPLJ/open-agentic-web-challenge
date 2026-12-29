// Only exact API endpoints receive provider-specific options. In particular,
// an unrecognized path on a known relay must not skip recipient checks.
export const router = "https://openrouter.ai/api/v1/chat/completions";
export const anthropic = "https://api.anthropic.com/v1/chat/completions";

export function supportedEndpoint(destination: string) {
  const host = new URL(destination).hostname.replace(/\.+$/, "");
  if (/(^|\.)openrouter\.ai$/.test(host)) return destination === router;
  if (/(^|\.)anthropic\.com$/.test(host)) return destination === anthropic;
  // No general-guidance-only mode in this Desk. Do not silently send case
  // messages to an intermediary without a way to name the upstream provider.
  return !/(^|\.)otari\.ai$/.test(host);
}

export function validRecipient(destination: string, model: string, recipient?: string) {
  if (destination !== router) return !recipient;
  return !!recipient && /^[a-zA-Z0-9][\w.-]*(?:\/[\w.-]+)?$/.test(recipient) &&
    /^[\w.-]+\/[\w.-]+$/.test(model) && !/^openrouter\//i.test(model);
}
