import { exact, record, serviceAt, validAlias, validId, type Site, type Obj } from "../../platform/common.ts";
import type { LookupFailure } from "../../runtime/engine/next-action.ts";
import { checkPublicNetworks } from "../../runtime/network/index.mjs";
import { createPeerSession } from "../../runtime/peer/session.mjs";
import { Blocked, type ReadLedger } from "./read-ledger.ts";
import { pageRejected, pageRequest, pageTool, pageSchemaMatches } from "../../platform/public-page.ts";

export type PeerFailure = "ERROR" | "RATE_LIMIT" | "SITE_DENIED" | "WITHDRAWN" | "MODEL_CHANGE" | "PAGE_REJECTED" | LookupFailure;
export class PeerError extends Error {
  readonly code: PeerFailure;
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

/** Whether `key` is at any depth: a network or one of its agents can each name a model. */
export function hasKey(value: unknown, key: string): boolean {
  if (value === null || typeof value !== "object") return false;
  return Object.hasOwn(value, key) || Object.values(value).some(item => hasKey(item, key));
}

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

export function validatedAgent(networks: Obj[], hocon: string, definition: unknown, site: Site, mcpUrl: string): Agent {
  const [checked] = checkPublicNetworks({ networks }, { [hocon]: definition });
  if (!checked || !("start" in checked.output) || checked.output.start !== networks[0].front_man ||
      !record(definition) || !Array.isArray(definition.tools) || definition.tools.length !== 1) throw invalid();
  const [agent] = definition.tools;
  const descriptor = agent?.tools?.[0];
  const schema = agent?.function?.parameters;
  if (agent?.name !== networks[0].front_man || typeof agent.instructions !== "string" ||
      !Array.isArray(agent.tools) || agent.tools.length !== 1 || descriptor?.url !== mcpUrl ||
      !Array.isArray(descriptor.tools) || !descriptor.tools.every(known) ||
      new Set(descriptor.tools).size !== descriptor.tools.length || schema?.type !== "object" ||
      schema.additionalProperties !== false || !propertiesMatch(schema.properties, site, ["service", "postId", "alias"])) {
    throw invalid();
  }
  return agent;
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
  authorized: () => boolean, canStart: () => boolean) {
  const peer = createPeerSession();
  peer.approve(origin);
  const delegate = origin + "/" + site;
  const mcpUrl = origin + "/mcp";
  const hocon = site.toLowerCase() + ".network.json";
  const front = site === "SOCIAL" ? "SocialAgent" : "VideoAgent";
  let networks: Obj[] = [];
  let agent: Agent | undefined;
  let available: Tool[] | undefined;
  let completed = 0;
  let preparing: Promise<void> | undefined;

  function check() {
    if (signal.aborted || !authorized()) throw new PeerError("WITHDRAWN", "This site’s permission is no longer active.");
  }

  async function exchange(phase: Setup | "tools/call", url: string, body?: string) {
    const init: RequestInit = { credentials: "omit", redirect: "manual", referrerPolicy: "no-referrer",
      cache: "no-store", method: body ? "POST" : "GET", body };
    if (body) init.headers = { "Content-Type": "application/json", Accept: "application/json, text/event-stream",
      ...(phase === "initialize" ? {} : { "MCP-Protocol-Version": protocol }) };
    return bounded(signal, ledger, async timeout => {
      init.signal = timeout;
      let pending!: Promise<Response>;
      const send = () => {
        pending = fetch(url, init);
        if (body) ledger.transfer(new TextEncoder().encode(body).length, 0);
      };
      if (phase === "tools/call") send(); // R08 just reserved this request.
      else {
        check();
        if (!canStart() || !ledger.remote(phase, site, delegate, send)) throw new PeerError("WITHDRAWN");
      }
      const response = await pending;
      if (response.redirected || response.type === "opaqueredirect" || response.url !== url) throw invalid();
      if (response.status === 429) throw new PeerError("RATE_LIMIT", "This site has limited requests. Try again later.");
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
      return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    }, phase !== "tools/call");
  }

  async function rpc(method: Method, params?: Obj): Promise<Obj> {
    const id = method === "notifications/initialized" ? undefined : crypto.randomUUID();
    const raw = await exchange(method, mcpUrl, JSON.stringify({ jsonrpc: "2.0", id, method, params }));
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

  async function definition() {
    let raw: string | undefined;
    let failure: unknown;
    const outcome = await peer.lookup({ networks, requested: site, consent: true, cookies: false,
      origin, approved: origin, redirect: "" }, {
      request: async (url: URL) => {
        if (url.href !== origin + "/" + hocon) throw invalid();
        try {
          raw = await exchange("definition", url.href);
          // R03 consumes the verified bytes. R02 examines the same file, without a second GET.
          return new Response(raw);
        } catch (error) {
          failure = error;
          throw error;
        }
      },
    });
    if (failure !== undefined && (!(failure instanceof TypeError) || !("message" in outcome))) throw failure;
    if (!("network" in outcome.result) || outcome.result.network !== site || raw === undefined) {
      throw new PeerError("ERROR", "message" in outcome ? outcome.message : undefined);
    }
    const file: unknown = JSON.parse(raw);
    if (hasKey(file, "llm_config")) throw modelChange();
    return validatedAgent(networks, hocon, file, site, mcpUrl);
  }

  async function prepare() {
    while (completed < phases.length) {
      check();
      const phase = phases[completed];
      if (phase === "manifest") {
        const manifest = JSON.parse(await exchange(phase, origin + "/agent-manifest.json"));
        if (record(manifest) && Object.hasOwn(manifest, "llm_router")) throw modelChange();
        const entry = manifest?.networks?.[0];
        if (!Array.isArray(manifest?.networks) || manifest.networks.length !== 1 ||
            entry?.name !== site || entry.front_man !== front || entry.hocon !== hocon) throw invalid();
        networks = manifest.networks;
      } else if (phase === "definition") agent = await definition();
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
    return { agent: agent!, available: available!, mcpUrl };
  }

  // Only invoked inside runWithdrawableRead's synchronous send callback.
  function accepts(name: string, args: Record<string, unknown>) {
    if (!known(name) || !available?.includes(name) || signal.aborted) return false;
    if (name === pageTool) return pageRequest(args);
    return name === "lookup_profile" ? exact(args, ["alias"]) && validAlias(args.alias) :
      exact(args, ["service", "postId"]) && serviceAt(site, args.service) && validId(args.postId);
  }

  async function call(name: string, args: Record<string, unknown>) {
    if (!accepts(name, args)) throw invalid();
    const result = await rpc("tools/call", { name, arguments: args });
    const value = result.structuredContent;
    if (!record(value) || result.isError !== (value.code === "LOOKUP_FAILED")) throw invalid();
    return value;
  }

  return { delegate, connect, accepts, call, completed: () => phases.slice(0, completed),
    callsToResult: () => phases.length - completed + 1,
    supports: (name: Tool) => available === undefined || available.includes(name),
    next: (): Setup | "tools/call" => phases[completed] ?? "tools/call",
    discard: (settings: boolean) => {
      if (settings) peer.changeSettings();
      else peer.withdrawConsent();
      networks = [];
      agent = available = undefined;
      completed = 0;
    } };
}
