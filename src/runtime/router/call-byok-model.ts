import { exact } from "../../platform/common.ts";
/**
 * The one model request of the BYOK route (R04-04). It goes to the chosen provider
 * and nowhere else: a refusal is not retried, forwarded or handed to another
 * provider, and a redirect is not followed. The result of a stop names no route
 * and no provider, so what comes after has nothing else to call.
 *
 * The key is read at the call and put in the authorization header only. It is not
 * kept, logged or carried in a result; the tab session holds it and drops it.
 *
 * An address the visitor did not type gets no key before they confirm it (R04-05).
 */

import type { RouterResult } from "./decide-model-route.ts";
import { deskOptions } from "../public/desk-options.ts";
import { localModels } from "../../site-config.ts";
import { anthropic, bases, router, supportedEndpoint, validRecipient, isLocal, isOtari, otariMode, probeOnly, type OtariMode } from "./model-profiles.ts";
import { halt } from "./halt.ts";
import { namesUser } from "./names-user.ts";

// Only the public API's single text part is interchangeable with a string.
// Multiple parts, refusals, media and embedded calls are never concatenated.
function completionText(content: unknown) {
  if (typeof content === "string") return content;
  if (Array.isArray(content) && content.length === 1 && exact(content[0],["type","text"]) &&
      content[0].type === "text" && typeof content[0].text === "string") return content[0].text;
}

export type ByokRoute = Extract<RouterResult, { route: "BYOK" }>;

/** Caller-selected operation. Never infer a model setting from message text. */
export type ModelOperation = typeof deskOptions.name | "Planner.initial" | "Intake.followup" | "Planner.followup" | "Desk.lookup";

function reasoningEffort(destination: string, model: string, operation?: ModelOperation) {
  if (!operation) return;
  if (destination === bases.google + "/chat/completions" && model === "gemini-helium")
    return operation === deskOptions.name || operation === "Intake.followup" ? "minimal" : "low";
  if (destination === bases.openai + "/chat/completions" && /^gpt-6-luna(?:-\d{4}-\d{2}-\d{2})?$/.test(model))
    return operation === deskOptions.name ? "none" : operation === "Planner.initial" ? "low" : undefined;
}

export type ModelMessage = { readonly role: string; readonly content: string;
  readonly tool_call_id?: string; readonly tool_calls?: readonly {
    id: string; type: "function"; function: { name: typeof deskOptions.name; arguments: string };
  }[] };

/** As in the router's result, `calls` is 0 on a stop: no model answered and none is called next. */
export type ModelCallResult = { reply: string; guideCall?: string } | { state: "SETUP" | "STOP"; calls: 0 };

/** Local diagnostics only. A fetch attempt does not establish delivery or billing. */
export type ModelFailure = {
  attempted: boolean;
  /** Parsed locally. No raw header or response text enters the view. */
  retryAt?: number;
  kind: "SETTINGS" | "REFUSED" | "DIRECT" | "LIMIT" | "PROVIDER" | "RESPONSE" | "TOOL" | "INCOMPLETE" | "FILTERED" | "TIMEOUT";
};

/**
 * Where `route.provider` came from, as the caller knows it. It is never taken from
 * the address or from what a link, a peer or a query says about itself.
 */
export type ProviderAddress = {
  readonly otari?: Readonly<{ destination: string; model: string; mode: OtariMode }>;
  readonly recipient?: string;
  /** "TYPED" only if the visitor typed the address in. Anything else, or nothing, is external. */
  readonly origin?: "TYPED" | "PRESET" | "LINK" | "PEER" | "QUERY";
  /**
   * Asks the visitor about an external address, showing where the key would go.
   * Only `true` sends. It is asked at every call, so a yes is remembered by the caller.
   */
  readonly confirm?: (destination: string) => boolean | Promise<boolean>;
};

/** No answer is a no: a missing or failing question does not send. */
async function mayReceiveKey(address: ProviderAddress | undefined, destination: string): Promise<boolean> {
  if (address?.origin === "TYPED" && !isOtari(destination)) return true;
  try {
    return (await address?.confirm?.(destination)) === true;
  } catch {
    return false;
  }
}

/** Plain HTTP does not leave this machine on these, so a key may go over it. */
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * A provider given without a scheme is an HTTPS one, never a path on this site.
 * Nothing is returned where the key would travel unencrypted to another machine.
 */
export function completionsUrl(provider: string): string | undefined {
  if (!provider.trim() || namesUser(provider) || /[\\\s#]/u.test(provider)) return undefined;
  const url = new URL(provider.includes("://") ? provider : `https://${provider}`);
  if (url.username || url.password) return undefined;
  if (url.protocol !== "https:" && !(url.protocol === "http:" && LOOPBACK.has(url.hostname))) return undefined;
  url.pathname = `${url.pathname.replace(/\/+$/, "")}/chat/completions`;
  return url.href;
}

// Retry-After can carry seconds or an HTTP date. CORS may hide it.
function retryAfter(response: Response): number | undefined {
  const header = response.headers?.get("Retry-After")?.trim();
  if (!header) return;
  const now = Date.now();
  const date = /^\d+$/.test(header) ? now + Number(header) * 1000
    : /^[A-Z][a-z]{2}, \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT$/.test(header)
      ? Date.parse(header) : NaN;
  if (Number.isSafeInteger(date) && date > now && date <= 8.64e15) return date;
}

export async function callByokModel(
  route: ByokRoute | Extract<RouterResult, { route: "LOCAL" }>,
  messages: readonly ModelMessage[],
  /** The reader R04 was given (D17). It gives nothing once the key was dropped. */
  readKey: () => string | undefined,
  fetch: typeof globalThis.fetch,
  address: ProviderAddress,
  /** Aborts when nothing more may be sent for this message (D17). */
  signal?: AbortSignal,
  onFailure?: (failure: ModelFailure) => void,
  operation?: ModelOperation,
): Promise<ModelCallResult> {
  const fail = (state: "SETUP" | "STOP", kind: ModelFailure["kind"], attempted = false, retryAt?: number) => {
    if (!signal?.aborted) onFailure?.({ kind, attempted, ...(retryAt && { retryAt }) });
    return halt(state);
  };
  const { provider, model } = route;
  if (signal?.aborted) return halt("STOP");
  const local = route.route === "LOCAL" && isLocal(provider);
  if ((!local && route.route !== "BYOK") || route.ready !== true || typeof model !== "string" || !model.trim())
    return fail("SETUP", "SETTINGS");
  // Fixed before the visitor is asked, so what they confirm is what gets the key.
  let destination: string | undefined;
  try {
    destination = completionsUrl(provider);
  } catch {
    return fail("SETUP", "SETTINGS");
  }
  const recipient = address?.recipient;
  if (!destination || (!localModels.length && !destination.startsWith("https://")) ||
      !validRecipient(destination, model, recipient)) return fail("SETUP", "SETTINGS");
  // Consent covers an exact region, selector and routing mode, even for a typed URL.
  const probe = probeOnly(destination, model);
  if (isOtari(destination)) {
    if (probe) {
      if (address?.otari || operation || messages.length !== 1 || messages[0]?.role !== "user" ||
          messages[0].content !== "Reply with OK.") return fail("SETUP", "SETTINGS");
    } else {
      const consent = address?.otari;
      if (!consent || consent.destination !== destination || consent.model !== model ||
          consent.mode !== otariMode(model) || !address.confirm) return fail("SETUP", "SETTINGS");
    }
  } else if (address?.otari || !supportedEndpoint(destination)) return fail("SETUP", "SETTINGS");
  const held = readKey()?.trim();
  if ((!held && !local) || (held && !/^[!-~]+$/.test(held))) return fail("SETUP", "SETTINGS");
  if (held && (destination.includes(held) || model.includes(held))) return fail("STOP", "SETTINGS");
  if (!(await mayReceiveKey(address, destination))) return fail("STOP", "SETTINGS");
  let body: string;
  try {
    const tools = operation === deskOptions.name ? [{ type: "function", function: deskOptions }] : undefined;
    const effort = reasoningEffort(destination, model, operation);
    body = JSON.stringify({ model, messages: probe ? [{ role: "user", content: "Reply with OK." }] : messages, tools,
      ...(destination === router ? { provider: { only: [recipient], allow_fallbacks: false } } : {}),
      ...(effort && { reasoning_effort: effort }),
    });
  } catch {
    return fail("STOP", "SETTINGS");
  }
  // Read after the answer: the key may have been dropped while the visitor was asked.
  if (signal?.aborted) return halt("STOP");
  const key = readKey()?.trim();
  if (key !== held || (!key && !local)) return fail("SETUP", "SETTINGS");
  if (key && (destination.includes(key) || body.includes(key))) return fail("STOP", "SETTINGS");
  let response: Response;
  try {
    response = await fetch(destination, {
      method: "POST",
      headers: { "content-type": "application/json", ...(key ? { authorization: `Bearer ${key}` } : {}),
        ...(destination === anthropic ? { "anthropic-dangerous-direct-browser-access": "true" } : {}) },
      body,
      credentials: "omit",
      redirect: "error",
      referrerPolicy: "no-referrer",
      signal,
    });
  } catch {
    // Cancelled by the caller: there is nothing to set up.
    if (signal?.aborted) return halt("STOP");
    // A page is not told why: a CORS block, a redirect and a dead network look alike.
    return fail("SETUP", "DIRECT", true);
  }
  if (signal?.aborted) return halt("STOP");
  if (response.status === 401 || response.status === 403) return fail("SETUP", "REFUSED", true);
  if (response.status === 429) return fail("STOP", "LIMIT", true, retryAfter(response));
  if (!response.ok) return fail("STOP", "PROVIDER", true);
  try {
    const data = await response.json();
    if (signal?.aborted) return halt("STOP");
    const choice = Array.isArray(data?.choices) && data.choices.length === 1 && data.choices[0];
    const message = choice?.message;
    if (choice?.finish_reason === "length") return fail("STOP", "INCOMPLETE", true);
    if (choice?.finish_reason === "content_filter" || message?.refusal) return fail("STOP", "FILTERED", true);
    if (message?.function_call != null || (choice?.finish_reason === "tool_calls" && !message?.tool_calls?.length))
      return fail("STOP", "TOOL", true);
    if (!message ||
        (message.role !== undefined && message.role !== "assistant") ||
        (choice.finish_reason !== undefined && choice.finish_reason !== "stop" && choice.finish_reason !== "tool_calls"))
      return fail("STOP", "RESPONSE", true);
    const calls = message?.tool_calls;
    if (calls != null && !(Array.isArray(calls) && !calls.length)) {
      const one = Array.isArray(calls) && calls.length === 1 && calls[0];
      if ((choice.finish_reason !== undefined && choice.finish_reason !== "tool_calls") ||
          operation !== deskOptions.name || one?.type !== "function" ||
          typeof one.id !== "string" || !/^[A-Za-z0-9_.:-]{1,128}$/.test(one.id) || (key && one.id.includes(key)) ||
          one.function?.name !== deskOptions.name || typeof one.function.arguments !== "string" ||
          (one.function.arguments !== "" && !/^\s*\{\s*\}\s*$/.test(one.function.arguments)))
        return fail("STOP", "TOOL", true);
      return { reply: "", guideCall: one.id };
    }
    const reply = completionText(message.content);
    return typeof reply === "string" && reply.trim() && (!key || !reply.includes(key))
      ? { reply } : fail("STOP", "RESPONSE", true);
  } catch {
    return fail("STOP", "RESPONSE", true);
  }
}
