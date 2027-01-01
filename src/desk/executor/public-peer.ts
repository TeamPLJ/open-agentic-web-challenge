import { exact, record, serviceAt, validAlias, validId, type Site, type Obj } from "../../platform/common.ts";
import type { LookupFailure } from "../../runtime/engine/next-action.ts";
import { checkPublicList } from "../../runtime/public/judge.mjs";
import { changesModel, createPeerSession } from "../../runtime/peer/session.mjs";
import { Blocked, type ReadLedger } from "./read-ledger.ts";
import { pageRejected, pageRequest, pageTool, pageSchemaMatches } from "../../platform/public-page.ts";

export type DemoView = Readonly<{ site: Site; origin: string; view: string; expiresAt: number }>;
export type DemoViewReader = (site: Site) => DemoView | undefined;

export function validDemoView(value: DemoView | undefined, site: Site, origin: string): value is DemoView {
  return !!value && value.site === site && value.origin === origin &&
    Number.isSafeInteger(value.expiresAt) && value.expiresAt > Date.now() &&
    typeof value.view === "string" && /^view_[A-Za-z0-9_-]{43}$/.test(value.view);
}

export type PeerFailure = "ERROR" | "RATE_LIMIT" | "SITE_DENIED" | "WITHDRAWN" | "MODEL_CHANGE" | "PAGE_REJECTED" | LookupFailure;
export class PeerError extends Error {
  readonly code: PeerFailure;
  retryAt?: number;
  static limited(reply: Response) {
    const error = new PeerError("RATE_LIMIT", "This site has limited requests. Try again later.");
    const value = reply.headers.get("retry-after")?.trim();
    if (value) {
      const until = /^\d+$/.test(value) ? Date.now() + Number(value) * 1000 : Date.parse(value);
      if (Number.isFinite(new Date(until).getTime())) error.retryAt = until;
    }
    return error;
  }
  constructor(code: PeerFailure, message = "Could not verify this site’s response. Further calls are on hold.") {
    super(message);
    this.code = code;
  }
}

const protocol = "2025-11-25";
const phases = ["manifest", "definition", "initialize", "notifications/initialized", "tools/list"] as const;
type Setup = typeof phases[number];
type Method = Exclude<Setup, "manifest" | "definition"> | "tools/call";
type Tool = "lookup_profile" | "get_post_public" | typeof pageTool;
type Agent = { instructions: string; name: string; tools: [{ url: string; tools: Tool[] }] };
const known = (name: unknown): name is Tool => name === "lookup_profile" || name === "get_post_public" || name === pageTool;
const invalid = () => new PeerError("ERROR");
const modelChange = () => new PeerError("MODEL_CHANGE",
  "This site tried to change your model or key settings. Your settings are unchanged and calls to this site have stopped.");

function propertiesMatch(input: unknown, site: Site, names: string[]) {
  if (!exact(input, names)) return false;
  return names.every(name => {
    const field = input[name];
    if (!record(field) || field.type !== "string") return false;
    if (name === "service") {
      const services = site === "VIDEO" ? ["VIDEO"] : ["PROFILE", "PHOTO"];
      return exact(field, ["type", "enum"]) && Array.isArray(field.enum) && field.enum.length === services.length &&
        services.every(value => (field.enum as unknown[]).includes(value));
    }
    return exact(field, ["type", "pattern"]) && field.pattern ===
      (name === "alias" ? "^[A-Za-z0-9_.]{1,30}$" : "^(0|[1-9][0-9]{0,17})$");
  });
}

function validatedAgent(start: string, definition: unknown, site: Site, mcpUrl: string): Agent {
  if (!record(definition) || !Array.isArray(definition.tools) || definition.tools.length !== 1) throw invalid();
  const [agent] = definition.tools;
  const descriptor = agent?.tools?.[0];
  const schema = agent?.function?.parameters;
  if (agent?.name !== start || typeof agent.instructions !== "string" ||
      !Array.isArray(agent.tools) || agent.tools.length !== 1 || descriptor?.url !== mcpUrl ||
      !Array.isArray(descriptor.tools) || !descriptor.tools.every(known) ||
      new Set(descriptor.tools).size !== descriptor.tools.length || schema?.type !== "object" ||
      schema.additionalProperties !== false || !propertiesMatch(schema.properties, site, ["service", "postId", "alias"])) {
    throw invalid();
  }
  return { name: start, instructions: agent.instructions, tools: [{ url: mcpUrl, tools: [...descriptor.tools] }] };
}

export function checkResponse(response: Response, url: string, mode: RequestMode | undefined) {
  if (response.redirected || response.type === "opaque" || response.type === "opaqueredirect" ||
      response.url !== url) throw invalid();
  // Successful, readable CORS-mode fetch. The browser hides ACAO from JS.
  const https = new URL(response.url).protocol === "https:";
  const cors = mode === "cors" && response.type !== "error";
  if (!https || !cors) throw invalid();
  return { https, cors };
}

/** Both callers use mode: cors and checkResponse before handing a readable file to R01.
 * Do not accept manifest claims about HTTPS, CORS or the destination of the next fetch. */
export function approvedDefinition(site: Site, origin: string, signal: AbortSignal) {
  if (!URL.canParse(origin) || new URL(origin).origin !== origin || new URL(origin).protocol !== "https:") throw invalid();
  const peer = createPeerSession();
  peer.approve(origin);
  const current = peer.capture(origin);
  const active = () => current() && !signal.aborted;
  const hocon = site.toLowerCase() + ".network.json";
  const front = site === "SOCIAL" ? "SocialAgent" : "VideoAgent";
  let networks: Obj[] = [];

  function manifest({ raw, https, cors }: { raw: string; https: boolean; cors: boolean }) {
    if (!active()) throw new PeerError("WITHDRAWN");
    const file: unknown = JSON.parse(raw);
    if (!record(file)) throw invalid();
    if (changesModel(file)) throw modelChange();
    const list = checkPublicList({ networks: file.networks, https, cors });
    if (!("networks" in list)) throw invalid();
    const entry = list.networks.find((row: Obj) => row.name === site);
    if (!entry || entry.front_man !== front || entry.hocon !== hocon) throw invalid();
    networks = list.networks;
  }

  async function read(load: (url: string) => Promise<string>) {
    if (!active()) throw new PeerError("WITHDRAWN");
    let failure: unknown;
    const outcome = await peer.validatedLookup({ networks, requested: site, consent: true, cookies: false,
      origin, approved: origin, redirect: "" }, {
      request: async (url: URL) => {
        if (!active() || url.href !== origin + "/" + hocon) throw invalid();
        try {
          const raw = await load(url.href);
          if (!active()) throw new PeerError("WITHDRAWN");
          return new Response(raw);
        } catch (error) {
          failure = error;
          throw error;
        }
      },
    });
    if (!active()) throw new PeerError("WITHDRAWN");
    if (failure !== undefined && (!(failure instanceof TypeError) || !("message" in outcome))) throw failure;
    if ("reason" in outcome && outcome.reason === "MODEL_CHANGE") throw modelChange();
    if (!("verified" in outcome)) throw new PeerError("ERROR", "message" in outcome ? outcome.message : undefined);
    const { row, url, body, start, current } = outcome.verified;
    if (!current() || row.name !== site || start !== front || outcome.verified.origin !== origin ||
        url !== origin + "/" + hocon) throw invalid();
    return validatedAgent(start, body, site, origin + "/mcp");
  }

  return { manifest, read, active, discard(settings: boolean) {
    if (settings) peer.changeSettings();
    else peer.withdrawConsent();
    networks = [];
  } };
}

function availableTools(agent: Agent, site: Site, tools: unknown): Tool[] {
  if (!Array.isArray(tools)) throw invalid();
  const available: Tool[] = [];
  const seen = new Set<string>();
  for (const item of tools) {
    if (!record(item) || typeof item.name !== "string" || seen.has(item.name)) throw invalid();
    seen.add(item.name);
    if (!known(item.name) || !agent.tools[0].tools.includes(item.name)) continue;
    const names = item.name === "lookup_profile" ? ["alias"] : ["service", "postId"];
    const schema = item.inputSchema;
    if (item.name === pageTool) {
      if (!record(item.annotations) || item.annotations.readOnlyHint !== true || !pageSchemaMatches(schema)) throw invalid();
      available.push(item.name);
      continue;
    }
    if (!record(item.annotations) || item.annotations.readOnlyHint !== true ||
        !exact(schema, ["type", "properties", "required", "additionalProperties"]) ||
        schema.type !== "object" || schema.additionalProperties !== false ||
        !Array.isArray(schema.required) || schema.required.length !== names.length ||
        !names.every(key => (schema.required as unknown[]).includes(key)) ||
        !propertiesMatch(schema.properties, site, names)) throw invalid();
    available.push(item.name);
  }
  return available;
}

// Even an uncooperative model or transport cannot keep an execution slot after withdrawal.
export async function bounded<T>(lifetime: AbortSignal, ledger: ReadLedger,
  operation: (signal: AbortSignal) => Promise<T>, resumable = true): Promise<T> {
  const timer = AbortSignal.timeout(ledger.availableMs());
  const signal = AbortSignal.any([lifetime, timer]);
  signal.throwIfAborted();
  let reject!: (reason: unknown) => void;
  const cancellation = new Promise<never>((_, fail) => { reject = fail; });
  const stop = () => reject(signal.reason);
  signal.addEventListener("abort", stop, { once: true });
  try {
    return await Promise.race([operation(signal), cancellation]);
  } catch (error) {
    // Only the executor's own time limit is extendable. A lost tools/call
    // remains an unknown outcome, even when the cause was a timeout.
    if (timer.aborted && signal.reason === timer.reason && !lifetime.aborted) {
      ledger.deadline();
      if (resumable) throw new Blocked({ state: "OVER_BUDGET", limit: "seconds" });
    }
    throw error;
  } finally {
    signal.removeEventListener("abort", stop);
  }
}

/** One peer belongs to one live D05 authority. The approved origin is the only
 * source of addresses. Returned URLs and tool names never decide where to send. */
export function createPublicPeer(site: Site, origin: string, signal: AbortSignal, ledger: ReadLedger,
  authorized: () => boolean, canStart: () => boolean, demoView?: DemoViewReader,
  onViewRejected?: (site: Site) => void) {
  const definition = approvedDefinition(site, origin, signal);
  const delegate = origin + "/" + site;
  const mcpUrl = origin + "/mcp";
  let agent: Agent | undefined;
  let available: Tool[] | undefined;
  let completed = 0;
  let preparing: Promise<void> | undefined;

  // Anonymous tool inspection explicitly omits the reader. A supplied reader must
  // keep returning the same live capability for the whole delegation.
  let pinned = structuredClone(demoView?.(site));
  function authorizedView() {
    if (!demoView) return true;
    const live = demoView(site);
    return !!pinned && validDemoView(live, site, origin) &&
      live.view === pinned.view && live.expiresAt === pinned.expiresAt;
  }

  function check() {
    if (!definition.active() || !authorized() || !authorizedView()) throw new PeerError("WITHDRAWN", "This site’s permission is no longer active.");
  }

  async function exchange(phase: Setup | "tools/call", url: string, body?: string) {
    // MCP reads are POSTs with explicit HTTP no-store so Chrome may reuse
    // the CORS preflight. Discovery GETs still bypass the browser cache.
    const init: RequestInit = { mode: "cors", credentials: "omit", redirect: "manual", referrerPolicy: "no-referrer",
      cache: body ? "default" : "no-store", method: body ? "POST" : "GET", body };
    if (body) init.headers = { "Content-Type": "application/json", "Cache-Control": "no-store", Accept: "application/json, text/event-stream",
      ...(phase === "initialize" ? {} : { "MCP-Protocol-Version": protocol }) };
    return bounded(signal, ledger, async timeout => {
      init.signal = timeout;
      let pending!: Promise<Response>;
      const send = () => {
        check();
        if (body && demoView) {
          if (url !== mcpUrl) throw invalid();
          init.headers = { ...init.headers, "X-Demo-View": pinned!.view };
        }
        pending = fetch(url, init);
        if (body) ledger.transfer(new TextEncoder().encode(body).length, 0);
      };
      if (phase === "tools/call") send(); // R08 just reserved this request.
      else {
        check();
        if (!canStart() || !ledger.remote(phase, site, delegate, send)) throw new PeerError("WITHDRAWN");
      }
      const response = await pending;
      const checked = checkResponse(response, url, init.mode);
      check();
      if (body && demoView && [401, 403, 410].includes(response.status)) {
        pinned = undefined;
        onViewRejected?.(site);
        throw new PeerError("WITHDRAWN");
      }
      if (response.status === 429) throw PeerError.limited(response);
      if (response.status === 403) throw new PeerError("SITE_DENIED", "This site declined the request.");
      const notification = phase === "notifications/initialized";
      if (response.status !== (notification ? 202 : 200)) throw invalid();
      if (!notification && response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
        throw invalid();
      }
      const bytes = await response.arrayBuffer();
      ledger.transfer(0, bytes.byteLength);
      check();
      if (bytes.byteLength > 1_048_576 || (notification && bytes.byteLength !== 0)) throw invalid();
      return { ...checked, raw: new TextDecoder("utf-8", { fatal: true }).decode(bytes) };
    }, phase !== "tools/call");
  }

  async function rpc(method: Method, params?: Obj): Promise<Obj> {
    const id = method === "notifications/initialized" ? undefined : crypto.randomUUID();
    const { raw } = await exchange(method, mcpUrl, JSON.stringify({ jsonrpc: "2.0", id, method, params }));
    if (id === undefined) return {};
    const reply: unknown = JSON.parse(raw);
    // Only a rejection bound to this page call is conclusive. An arbitrary
    // invalid-params error or a different request ID is still uncertain.
    if (method === "tools/call" && params?.name === pageTool &&
        exact(reply, ["jsonrpc", "id", "error"]) && reply.jsonrpc === "2.0" && reply.id === id &&
        exact(reply.error, ["code", "message"]) && reply.error.code === pageRejected.code &&
        reply.error.message === pageRejected.message) throw new PeerError("PAGE_REJECTED");
    if (!exact(reply, ["jsonrpc", "id", "result"]) || reply.jsonrpc !== "2.0" ||
        reply.id !== id || !record(reply.result)) throw invalid();
    return reply.result;
  }

  async function prepare() {
    while (completed < phases.length) {
      check();
      const phase = phases[completed];
      if (phase === "manifest") {
        definition.manifest(await exchange(phase, origin + "/agent-manifest.json"));
      } else if (phase === "definition") agent = await definition.read(async url => (await exchange(phase, url)).raw);
      else if (phase === "initialize") {
        const init = await rpc(phase, { protocolVersion: protocol, capabilities: {},
          clientInfo: { name: "Victim Desk", version: "1.0.0" } });
        if (init.protocolVersion !== protocol || !record(init.capabilities) || !record(init.capabilities.tools) ||
            !record(init.serverInfo) || init.serverInfo.name !== (site === "SOCIAL" ? "Weave-public" : "Frame-public")) {
          throw invalid();
        }
      } else if (phase === "notifications/initialized") await rpc(phase);
      else available = availableTools(agent!, site, (await rpc(phase)).tools);
      check();
      completed++;
    }
  }

  async function connect() {
    check();
    preparing ??= prepare().finally(() => { preparing = undefined; });
    await preparing;
    check();
    return { agent: structuredClone(agent!), available: [...available!], mcpUrl, origin };
  }

  // Only invoked inside runWithdrawableRead's synchronous send callback.
  function accepts(name: string, args: Record<string, unknown>) {
    if (!known(name) || !available?.includes(name) || !definition.active() || !authorized() || !authorizedView()) return false;
    if (name === pageTool) return pageRequest(args);
    return name === "lookup_profile" ? exact(args, ["alias"]) && validAlias(args.alias) :
      exact(args, ["service", "postId"]) && serviceAt(site, args.service) && validId(args.postId);
  }

  async function call(name: string, args: Record<string, unknown>) {
    if (!accepts(name, args)) throw invalid();
    const result = await rpc("tools/call", { name, arguments: args,
      ...(name === "get_post_public" && args.service !== "PROFILE" && { _meta: { "teamplj/publicContext": true } }) });
    const value = result.structuredContent;
    if (!record(value) || result.isError !== (value.code === "LOOKUP_FAILED")) throw invalid();
    return value;
  }

  return { delegate, connect, accepts, call, authorizedView, completed: () => phases.slice(0, completed),
    callsToResult: () => phases.length - completed + 1,
    supports: (name: Tool) => available === undefined || available.includes(name),
    next: (): Setup | "tools/call" => phases[completed] ?? "tools/call",
    discard: (settings: boolean) => {
      definition.discard(settings);
      pinned = undefined;
      agent = available = undefined;
      completed = 0;
    } };
}
