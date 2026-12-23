/**
 * The one model request of the BYOK route (R04-04). It goes to the chosen provider
 * and nowhere else: a refusal is not retried, forwarded or handed to another
 * provider, and a redirect is not followed. The result of a stop names no route
 * and no provider, so what comes after has nothing else to call.
 *
 * The key is read at the call and put in the authorization header only. It is not
 * kept, logged or carried in a result; the tab session holds it and drops it.
 */

import type { RouterResult } from "./decide-model-route.ts";

export type ByokRoute = Extract<RouterResult, { route: "BYOK" }>;

export type ModelMessage = { readonly role: string; readonly content: string };

/** As in the router's result, `calls` is 0 on a stop: no model answered and none is called next. */
export type ModelCallResult = { reply: string } | { state: "SETUP" | "STOP"; calls: 0 };

const halt = (state: "SETUP" | "STOP"): ModelCallResult => ({ state, calls: 0 });

/** A provider given without a scheme is an HTTPS one, never a path on this site. */
function completionsUrl(provider: string): string {
  const url = new URL(provider.includes("://") ? provider : `https://${provider}`);
  url.pathname = `${url.pathname.replace(/\/+$/, "")}/chat/completions`;
  return url.href;
}

export async function callByokModel(
  route: ByokRoute,
  messages: readonly ModelMessage[],
  /** The reader R04 was given (D17). It gives nothing once the key was dropped. */
  readKey: () => string | undefined,
  fetch: typeof globalThis.fetch,
): Promise<ModelCallResult> {
  const key = readKey();
  if (!key) return halt("SETUP");
  let response: Response;
  try {
    response = await fetch(completionsUrl(route.provider), {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify({ model: route.model, messages }),
      credentials: "omit",
      redirect: "error",
    });
  } catch {
    // A page is not told why: a CORS block, a redirect and a dead network look alike.
    return halt("SETUP");
  }
  if (response.status === 401 || response.status === 403) return halt("SETUP");
  if (!response.ok) return halt("STOP");
  try {
    const body = (await response.json()) as { choices?: { message?: { content?: unknown } }[] } | null;
    const reply = body?.choices?.[0]?.message?.content;
    return typeof reply === "string" ? { reply } : halt("STOP");
  } catch {
    return halt("STOP");
  }
}
