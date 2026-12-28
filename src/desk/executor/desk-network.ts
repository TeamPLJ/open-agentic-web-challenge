import { sites, standalone } from "../../site-config.ts";
import { optionsDefinition } from "../../runtime/public/desk-options.ts";
import type { Site } from "../../platform/common.ts";
import { checkPublicList } from "../../runtime/public/judge.mjs";
import { checkPublicNetworks } from "../../runtime/network/index.mjs";
import { nextAction } from "../../runtime/engine/next-action.ts";
import { INTAKE_INSTRUCTIONS } from "../chat/run-agent.ts";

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
  const manifest = await readPublic(origin + "/agent-manifest.json", signal);
  const list = checkPublicList({ networks: manifest?.networks, https: true, cors: true });
  if (!("networks" in list) || list.networks.length !== 1 || list.networks[0].name !== "DESK" ||
      list.networks[0].hocon !== "desk.network.json" || list.networks[0].front_man !== "Intake" ||
      !sameMembers(manifest.allowed_peers, peers.map(site => sites[site].origin))) throw invalid();
  const { hocon } = list.networks[0];
  const definition = await readPublic(origin + "/" + hocon, signal);
  signal.throwIfAborted();
  const [network] = checkPublicNetworks(list, { [hocon]: definition });
  const guide = !Boolean(standalone);
  const published = definition.tools?.find((tool: {name: string}) => tool.name === optionsDefinition.name);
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
  if (instructions.get(start) !== INTAKE_INSTRUCTIONS) throw invalid();

  function delegate(agent: Role, target: string, candidate?: { publicRefs: string[]; candidateRef: string }) {
    if (!instructions.has(agent)) return false;
    const result = nextAction({ start, agent, instructions: instructions.get(agent)!, message: "",
      ready: true, browser: true, budgetAllowed: true, allowed: internal[agent], publicRefs: candidate?.publicRefs,
      modelAnswer: { delegate: target, candidateRef: candidate?.candidateRef } });
    return "delegate" in result && result.delegate === target && result.candidateRef === candidate?.candidateRef;
  }

  function allowedPeers(site: Site, approvedOrigin: string) {
    const ref = references.get(site);
    return ref === approvedOrigin + "/" + site ? [ref] : [];
  }

  return Object.freeze({
    start, delegate, allowedPeers, plannerInstructions: instructions.get("Planner")!,
    ...(guide ? { publicOptions: () => ({
      supported: peers.filter(site => allowedPeers(site, sites[site].origin).length).map(site => ({
        name: site === "SOCIAL" ? "Weave" : "Frame", services: [...sites[site].services],
      })),
      investigation: "In the same consultation, confirm public clues and connect each site separately. Review each demo report before sending.",
      status: "Check an existing request. Open your saved case file and allow a status check on the original account.",
    }) } : {}),
    accepts(site: Site, approvedOrigin: string, delegate: string, name: string, mcpUrl: string) {
      return allowedPeers(site, approvedOrigin).includes(delegate) &&
        name === front[site] && mcpUrl === approvedOrigin + "/mcp";
    },
  });
}

export type DeskNetwork = Awaited<ReturnType<typeof loadDeskNetwork>>;

/** scripts/desk.ts is an HTTP-only standalone screen. HTTPS builds disable this exception. */
export async function pageNetwork(location: Pick<Location, "origin" | "protocol" | "hostname">) {
  if (standalone && location.protocol === "http:" &&
      (location.hostname === "127.0.0.1" || location.hostname === "localhost")) return;
  return loadDeskNetwork(location.origin);
}
