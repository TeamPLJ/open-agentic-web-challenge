import type { OperationReader } from "./desk-operations.ts";
import { sites, standalone } from "../../site-config.ts";
import { optionsDefinition } from "../../runtime/public/desk-options.ts";
import type { Site } from "../../platform/common.ts";
import { checkPublicList } from "../../runtime/public/judge.mjs";
import { checkPublicNetworks } from "../../runtime/network/index.mjs";
import { checkBudget, type BudgetResult } from "../../runtime/engine/check-budget.ts";
import { localLimits } from "./read-ledger.ts";
import { nextAction } from "../../runtime/engine/next-action.ts";
import { INTAKE_INSTRUCTIONS, INTAKE_OPERATIONS } from "../chat/intake-definition.ts";

const names = ["Intake", "Planner", "Normalizer", "Drafter"] as const;
type Role = typeof names[number];
const front = { SOCIAL: "SocialAgent", VIDEO: "VideoAgent" };
const peers = ["SOCIAL", "VIDEO"] as const;
const invalid = () => new Error("Invalid desk network");

function sameMembers(value: unknown, expected: readonly string[]) {
  return Array.isArray(value) && value.length === expected.length && expected.every(item => value.includes(item));
}

async function readPublic(url: string, signal: AbortSignal) {
  const response = await fetch(url, {
    signal, credentials: "omit", redirect: "error", referrerPolicy: "no-referrer", cache: "no-store",
  });
  // These two files are same-origin. Unlike a cross-origin peer, the page can inspect ACAO.
  if (response.status !== 200 || response.redirected || response.url !== url ||
      response.headers.get("access-control-allow-origin") !== "*" ||
      response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") throw invalid();
  return response.json();
}

/** Bind one HTTPS page to one R01/R02 snapshot. No peer is contacted here. */
export async function loadDeskNetwork(origin: string, signal = AbortSignal.timeout(15_000)) {
  if (origin !== sites.DESK.origin || new URL(origin).protocol !== "https:") throw invalid();
  return snapshot(origin, signal, false);
}

// The loopback preview owns the same public guide but no verified partner.
// Use the same metadata checks and never treat this as an HTTPS grant.
export async function previewNetwork(location: Pick<Location, "origin">) {
  const url = new URL(location.origin);
  if (!standalone || url.protocol !== "http:" || !["127.0.0.1","localhost"].includes(url.hostname) ||
      url.origin !== location.origin) throw invalid();
  return snapshot(url.origin, AbortSignal.timeout(15_000), true);
}

async function snapshot(origin: string, signal: AbortSignal, preview: boolean) {
  const manifest = await readPublic(origin + "/agent-manifest.json", signal);
  const list = checkPublicList({ networks: manifest?.networks, https: true, cors: true });
  if (!("networks" in list) || list.networks.length !== 1 || list.networks[0].name !== "DESK" ||
      list.networks[0].hocon !== "desk.network.json" || list.networks[0].front_man !== "Intake" ||
      !sameMembers(manifest.allowed_peers, peers.map(site => sites[site].origin))) throw invalid();
  const { hocon } = list.networks[0];
  const definition = await readPublic(origin + "/" + hocon, signal);
  signal.throwIfAborted();
  const [network] = checkPublicNetworks(list, { [hocon]: definition });
  const published = definition.tools?.find((tool: {name: string}) => tool.name === optionsDefinition.name);
  // The checked-in source template omits build-installed tools. Every
  // browser build requires the guide. Template fixtures may also include it.
  const guide = preview || !Boolean(standalone) || published !== undefined;
  if (guide && JSON.stringify(published) !== JSON.stringify(optionsDefinition)) throw invalid();
  if (network?.output.start !== "Intake" || definition.tools.length !== names.length + (guide ? 1 : 0) ||
      network.peerRefs.length !== peers.length) throw invalid();
  const start: "Intake" = network.output.start;
  // R02 aggregates all references. Keep the edges of each role separate and never
  // turn output.available (names only) into internal agents or address approvals.
  const references = new Map<Site, string>();
  for (const site of peers) {
    const ref = network.peerRefs.find((item: { name: string }) => item.name === site)?.ref;
    if (ref !== sites[site].origin + "/" + site) throw invalid();
    references.set(site, ref);
  }
  const internal: Record<Role, Role[]> = { Intake: ["Planner"], Planner: ["Normalizer", "Drafter"], Normalizer: [], Drafter: [] };
  const instructions = new Map<Role, string>();
  for (const name of names) {
    const role = definition.tools.find((tool: { name: string }) => tool.name === name);
    const expected = name === "Planner" ? [...internal[name], ...references.values()] :
      name === "Intake" && guide ? [...internal[name], optionsDefinition.name] : internal[name];
    if (!role || "class" in role || "toolbox" in role || typeof role.instructions !== "string" || !role.instructions.trim() ||
        !sameMembers(role.tools === undefined ? [] : role.tools, expected)) throw invalid();
    instructions.set(name, role.instructions);
  }
  // The tool cannot introduce an agent, peer reference or new instructions.
  const intake = definition.metadata?.operations?.Intake;
  if (instructions.get(start) !== INTAKE_INSTRUCTIONS || !intake || typeof intake !== "object" ||
      Array.isArray(intake) || Object.keys(intake).length !== Object.keys(INTAKE_OPERATIONS).length ||
      Object.entries(INTAKE_OPERATIONS).some(([key,value]) => intake[key] !== value)) throw invalid();

  // Investigation callers use this as a synchronous graph check. Their
  // executor owns actual attempts and elapsed time. Chat supplies its live decision.
  function delegate(agent: Role, target: string, candidate?: { publicRefs: string[]; candidateRef: string },
    decision?: BudgetResult) {
    if (!instructions.has(agent)) return false;
    const chain = agent === start ? [start] : [start, agent];
    const budget = decision ?? checkBudget({ restored: false, remoteStep: false,
      chain: [...chain, target], limits: localLimits().limits,
      projected: { depth: chain.length + 1, agent: 0, remote: 0, parallel: 0, seconds: 0 } });
    const result = nextAction({ start, agent, chain, instructions: instructions.get(agent)!, message: "",
      ready: true, browser: true, budgetAllowed: "allowed" in budget,
      budgetState: "state" in budget ? budget.state : undefined, allowed: internal[agent], publicRefs: candidate?.publicRefs,
      modelAnswer: { delegate: target, candidateRef: candidate?.candidateRef } });
    return "delegate" in result && result.delegate === target && result.candidateRef === candidate?.candidateRef;
  }

  function allowedPeers(site: Site, approvedOrigin: string) {
    if (preview) return [];
    const ref = references.get(site);
    return ref === approvedOrigin + "/" + site ? [ref] : [];
  }

  const operationInstructions: OperationReader = (role, operation) => {
    const prompt=definition.metadata?.operations?.[role]?.[operation];
    if (typeof prompt!=="string" || !prompt.trim()) throw invalid();
    return prompt;
  };
  return Object.freeze({
    ...(preview && { preview: true }),
    start, delegate, allowedPeers, plannerInstructions: instructions.get("Planner")!,
    operationInstructions,
    roleInstructions: (role: "Intake" | "Drafter" | "Normalizer") => instructions.get(role)!,
    ...(guide ? {
      publicOptions: () => ({
      supported: peers.filter(site => allowedPeers(site, sites[site].origin).length).map(site => ({
        name: site === "SOCIAL" ? "Weave" : "Frame", services: [...sites[site].services],
      })),
      investigation: preview ? "This standalone preview supports chat and case guidance only. Site connections and public searches need the connected desk." : "In the same consultation, confirm public clues and connect each site separately. Review each demo report before sending.",
      status: preview ? "A live status check requires the connected desk." : "Check an existing request. Open your saved case file and allow a status check on the original account.",
    }) } : {}),
    accepts(site: Site, approvedOrigin: string, delegate: string, name: string, mcpUrl: string) {
      return allowedPeers(site, approvedOrigin).includes(delegate) &&
        name === front[site] && mcpUrl === approvedOrigin + "/mcp";
    },
  });
}

type VerifiedNetwork = Awaited<ReturnType<typeof loadDeskNetwork>>;
export type DeskNetwork = Omit<VerifiedNetwork, "roleInstructions"|"operationInstructions"> & Partial<Pick<VerifiedNetwork, "roleInstructions"|"operationInstructions">>;

/** scripts/desk.ts is an HTTP-only standalone screen. HTTPS builds disable this exception. */
export async function pageNetwork(location: Pick<Location, "origin" | "protocol" | "hostname">) {
  if (standalone && location.protocol === "http:" &&
      (location.hostname === "127.0.0.1" || location.hostname === "localhost")) return;
  return loadDeskNetwork(location.origin);
}
