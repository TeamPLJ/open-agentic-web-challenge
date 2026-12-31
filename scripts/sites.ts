import { readFileSync } from "node:fs";
import { sites as template } from "../src/site-config.ts";
import { checkDeskOperations } from "../src/desk/executor/desk-operations.ts";
import { optionsDefinition } from "../src/runtime/public/desk-options.ts";
import { checkPublicList } from "../src/runtime/public/judge.mjs";
import { checkPublicNetworks } from "../src/runtime/network/index.mjs";

export const names = ["DESK", "SOCIAL", "VIDEO"] as const;
type Site = typeof names[number];
export const workers = { DESK: "plj-desk", SOCIAL: "plj-weave", VIDEO: "plj-frame" };
// A separate trio of loopback ports lets a rehearsal coexist with a live tab.
const start = Number(process.env.PLJ_LOCAL_PORT ?? 4440);
if (!Number.isInteger(start) || start < 1024 || start > 65533) throw Error("INVALID_LOCAL_PORT");
const loopback = { DESK: "desk.test:" + start, SOCIAL: "weave.test:" + (start+1), VIDEO: "frame.test:" + (start+2) };
const starts = { DESK: "Intake", SOCIAL: "SocialAgent", VIDEO: "VideoAgent" };
export type Mode = "standalone" | "local" | "production";

export function settings(mode: Mode, account = process.env.PLJ_WORKERS_SUBDOMAIN) {
  if (mode === "production" && (!account || !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(account)
    || /^(example|localhost|test|preview)$/.test(account))) throw Error("INVALID_WORKERS_SUBDOMAIN");
  function row<T extends Site>(site: T) {
    const origin = mode === "standalone" ? template[site].origin : "https://" +
      (mode === "local" ? loopback[site] : workers[site] + "." + account + ".workers.dev");
    const url = new URL(origin);
    if (url.origin !== origin || url.protocol !== "https:" || (mode === "production" && url.port))
      throw Error("INVALID_ORIGIN");
    return { site, origin, host: url.hostname, services: template[site].services };
  }
  return { DESK: row("DESK"), SOCIAL: row("SOCIAL"), VIDEO: row("VIDEO") };
}
export type Sites = ReturnType<typeof settings>;
const read = (path: string) => JSON.parse(readFileSync(path, "utf8"));
export function publicFiles(site: Site, sites: Sites) {
  const base = site.toLowerCase();
  const hocon = base + ".network.json";
  const networks = [{ name: site, front_man: starts[site], hocon }];
  const desk = "src/runtime/public/site/desk/";
  const definition = read((site === "DESK" ? desk : "src/platform/" + base + "-agent/") + hocon);
  let manifest;
  if (site === "DESK") {
    checkDeskOperations(definition.metadata?.operations);
    const source = read(desk + "agent-manifest.json");
    const peers = [sites.SOCIAL, sites.VIDEO];
    // The read-only guide is local to each build. Standalone can describe
    // the preview without gaining any access to partner sites.
    definition.tools[0].tools.push(optionsDefinition.name);
    definition.tools.push(structuredClone(optionsDefinition));
    const planner = definition.tools.find((tool: {name: string}) => tool.name === "Planner");
    for (const [i, peer] of peers.entries()) {
      const expected = template[peer.site].origin;
      const index = planner.tools.indexOf(expected + "/" + peer.site);
      if (source.allowed_peers[i] !== expected || index < 0) throw Error("INVALID_PEER_TEMPLATE");
      planner.tools[index] = peer.origin + "/" + peer.site;
    }
    if (source.allowed_peers.length !== peers.length) throw Error("UNEXPECTED_PEER");
    // The demo publisher router is not a deployed service. BYOK stays on the desk.
    manifest = { networks: source.networks, allowed_peers: peers.map(p => p.origin) };
  } else {
    definition.tools[0].tools[0].url = sites[site].origin + "/mcp";
    manifest = { networks, allowed_peers: [sites[site].origin] };
  }
  const list = checkPublicList({ networks: manifest.networks, https: true, cors: true });
  const checked = checkPublicNetworks(list, { [hocon]: definition }, undefined);
  const result = checked[0];
  const refs = site === "DESK" ? [sites.SOCIAL, sites.VIDEO].map(p => p.origin + "/" + p.site) : [];
  if (checked.length !== 1 || result.name !== site || result.output.start !== starts[site] ||
      manifest.networks[0].hocon !== hocon || result.problems.some((p: { rule: string }) => p.rule === "front.not_first") ||
      JSON.stringify(result.peerRefs.map((p: {ref: string}) => p.ref)) !== JSON.stringify(refs))
    throw Error("INVALID_PUBLIC_DEFINITION_" + site);
  return { "agent-manifest.json": manifest, [hocon]: definition };
}
